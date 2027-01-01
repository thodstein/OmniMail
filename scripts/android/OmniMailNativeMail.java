package app.omnimail.sovereign;

import android.content.pm.ApplicationInfo;
import android.util.Base64;
import android.webkit.WebView;
import com.sun.mail.imap.IMAPFolder;
import com.sun.mail.imap.IMAPMessage;
import com.sun.mail.imap.IMAPStore;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Properties;
import java.util.TimeZone;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import javax.activation.DataHandler;
import javax.mail.Address;
import javax.mail.FetchProfile;
import javax.mail.Flags;
import javax.mail.Folder;
import javax.mail.Message;
import javax.mail.MessagingException;
import javax.mail.Part;
import javax.mail.Session;
import javax.mail.Store;
import javax.mail.Transport;
import javax.mail.UIDFolder;
import javax.mail.internet.AddressException;
import javax.mail.internet.InternetAddress;
import javax.mail.internet.MimeBodyPart;
import javax.mail.internet.MimeMessage;
import javax.mail.internet.MimeMultipart;
import javax.mail.util.ByteArrayDataSource;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Standalone native IMAP/SMTP engine for the OmniMail Android shell.
 *
 * <p>The class intentionally has no AndroidX dependencies. Every request runs on daemon worker
 * threads and reports back to the web layer via the JavaScript bridge. Credentials are never
 * logged and are redacted from error messages.</p>
 */
public final class OmniMailNativeMail {
  private static final int MAX_SYNC_RAW_BYTES = 20 * 1024 * 1024;
  private static final int MAX_APPEND_BYTES = 20 * 1024 * 1024;
  private static final int MAX_SKIPPED_UIDS = 50;
  private static final int MAX_ATTACHMENTS = 50;
  private static final long MAX_TOTAL_ATTACHMENT_BYTES = 25L * 1024L * 1024L;
  private static final int IMAP_CONNECT_TIMEOUT_MS = 10000;
  private static final int IMAP_READ_TIMEOUT_MS = 12000;
  private static final int IMAP_WRITE_TIMEOUT_MS = 12000;
  private static final int IDLE_READ_TIMEOUT_MS = 300000;
  private static final long IDLE_ROTATE_MS = 5L * 60L * 1000L;
  private static final long IDLE_ROTATE_NANOS = TimeUnit.MINUTES.toNanos(5L);
  private static final int SMTP_CONNECT_TIMEOUT_MS = 10000;
  private static final int SMTP_READ_TIMEOUT_MS = 12000;
  private static final int SMTP_WRITE_TIMEOUT_MS = 12000;

  private static final ThreadFactory WORKER_FACTORY = daemonThreadFactory("OmniMailNativeMail-worker");
  private static final ThreadFactory WATCHDOG_FACTORY = daemonThreadFactory("OmniMailNativeMail-idle-watchdog");
  private static final ExecutorService EXECUTOR = Executors.newCachedThreadPool(WORKER_FACTORY);
  private static final ScheduledExecutorService WATCHDOG =
      Executors.newSingleThreadScheduledExecutor(WATCHDOG_FACTORY);
  private static final ConcurrentHashMap<String, IdleStream> IDLE_STREAMS =
      new ConcurrentHashMap<String, IdleStream>();

  private OmniMailNativeMail() {}

  /**
   * Executes a native mail action asynchronously. Non-idle actions always resolve through
   * {@code window.__omniNativeMailResolve(requestId, envelopeJson)}. The {@code idle} action is a
   * stream and reports through {@code window.__omniNativeMailEvent(...)} only.
   */
  public static void execute(
      final WebView webView, String requestId, final String action, final String payloadJson) {
    final String rid = requestId == null ? "" : requestId;
    final boolean allowLocalHosts = isDebuggableBuild(webView);

    if ("idle".equals(action)) {
      final IdleStream stream = new IdleStream();
      IdleStream previous = IDLE_STREAMS.put(rid, stream);
      if (previous != null) {
        previous.stop();
      }
      try {
        EXECUTOR.execute(
            new Runnable() {
              @Override
              public void run() {
                runIdle(webView, rid, payloadJson, stream, allowLocalHosts);
              }
            });
      } catch (RejectedExecutionException e) {
        IDLE_STREAMS.remove(rid, stream);
        emitEvent(webView, rid, "error", errorData("Native mail engine is shut down."));
        emitEvent(webView, rid, "close", new JSONObject());
      }
      return;
    }

    try {
      EXECUTOR.execute(
          new Runnable() {
            @Override
            public void run() {
              runAction(webView, rid, action, payloadJson, allowLocalHosts);
            }
          });
    } catch (RejectedExecutionException e) {
      resolve(webView, rid, 502, errorBody("Native mail engine is shut down."));
    }
  }

  private static boolean isDebuggableBuild(WebView webView) {
    if (webView == null) {
      return false;
    }
    try {
      ApplicationInfo info = webView.getContext().getApplicationInfo();
      return info != null && (info.flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    } catch (RuntimeException e) {
      return false;
    }
  }

  /** Stops an active IDLE stream. The idle worker emits a final {@code close} event. */
  public static void stopStream(String requestId) {
    if (requestId == null) {
      return;
    }
    IdleStream stream = IDLE_STREAMS.get(requestId);
    if (stream != null) {
      stream.stop();
    }
  }

  /** Stops every IDLE stream and tears down the native worker pools. */
  public static void shutdown() {
    for (IdleStream stream : IDLE_STREAMS.values()) {
      try {
        stream.stop();
      } catch (RuntimeException ignored) {
        // Best-effort shutdown of an individual stream; continue stopping the rest.
      }
    }
    IDLE_STREAMS.clear();
    WATCHDOG.shutdownNow();
    EXECUTOR.shutdownNow();
  }

  // ---------------------------------------------------------------------------------------------
  // Action dispatch
  // ---------------------------------------------------------------------------------------------

  private static void runAction(
      WebView webView,
      String requestId,
      String action,
      String payloadJson,
      boolean allowLocalHosts) {
    int status = 502;
    JSONObject body = errorBody("Mail request failed.");
    Secrets secrets = new Secrets();
    try {
      String actionName = action == null ? "" : action.trim();
      if (actionName.isEmpty()) {
        throw new ValidationException("Action is required.");
      }
      JSONObject payload = parsePayload(payloadJson);
      Secrets.collect(payload, secrets);

      switch (actionName) {
        case "folders":
          body = actionFolders(payload, secrets, allowLocalHosts);
          status = 200;
          break;
        case "sync":
          body = actionSync(payload, secrets, allowLocalHosts);
          status = 200;
          break;
        case "flags":
          body = actionFlags(payload, secrets, allowLocalHosts);
          status = 200;
          break;
        case "move":
          body = actionMove(payload, secrets, allowLocalHosts);
          status = 200;
          break;
        case "append":
          body = actionAppend(payload, secrets, allowLocalHosts);
          status = 200;
          break;
        case "smtpSend":
          body = actionSmtpSend(payload, secrets, allowLocalHosts);
          status = 200;
          break;
        default:
          throw new ValidationException("Unsupported action: " + actionName);
      }
    } catch (ValidationException e) {
      status = 400;
      body = errorBody(sanitizeText(e.getMessage(), secrets));
    } catch (Exception e) {
      status = 502;
      body = errorBody(sanitizeException(e, secrets));
    }
    resolve(webView, requestId, status, body);
  }

  private static JSONObject actionFolders(
      JSONObject payload, Secrets secrets, boolean allowLocalHosts) throws Exception {
    ImapConfig cfg = readImapConfig(payload, secrets, allowLocalHosts);
    Store store = null;
    try {
      store = connectImap(cfg, false, allowLocalHosts);
      List<FolderEntry> entries = listAllFolders(store);
      JSONArray foldersJson = new JSONArray();
      for (FolderEntry entry : entries) {
        JSONObject item = new JSONObject();
        put(item, "path", entry.path);
        put(item, "name", entry.name);
        put(item, "specialUse", entry.specialUse == null ? JSONObject.NULL : entry.specialUse);
        put(item, "delimiter", entry.delimiter);
        put(foldersJson, item);
      }
      JSONObject body = new JSONObject();
      put(body, "ok", true);
      put(body, "folders", foldersJson);
      return body;
    } finally {
      closeStoreQuietly(store);
    }
  }

  private static JSONObject actionSync(
      JSONObject payload, Secrets secrets, boolean allowLocalHosts) throws Exception {
    ImapConfig cfg = readImapConfig(payload, secrets, allowLocalHosts);
    int limit = parseSyncLimit(payload);
    Long sinceUid = optIntegralLong(payload.opt("sinceUid"));
    Long knownValidity = optIntegralLong(payload.opt("knownUidValidity"));
    String target = optString(payload, "folder", "").trim();
    if (target.isEmpty()) {
      target = "INBOX";
    }

    Store store = null;
    Folder folder = null;
    try {
      store = connectImap(cfg, false, allowLocalHosts);
      folder = store.getFolder(target);
      if (folder == null) {
        throw new MessagingException("Folder not found: " + target);
      }
      folder.open(Folder.READ_ONLY);
      if (!(folder instanceof IMAPFolder)) {
        throw new MessagingException("UID operations are not supported by this folder.");
      }
      IMAPFolder imapFolder = (IMAPFolder) folder;
      UIDFolder uidFolder = (UIDFolder) folder;
      long uidValidity = imapFolder.getUIDValidity();
      int exists = folder.getMessageCount();

      boolean canDelta =
          exists > 0
              && sinceUid != null
              && sinceUid.longValue() >= 0L
              && knownValidity != null
              && knownValidity.longValue() > 0L
              && knownValidity.longValue() == uidValidity;
      boolean delta = canDelta;
      SyncBatchResult result = new SyncBatchResult();

      List<SyncCandidate> candidates = new ArrayList<SyncCandidate>();
      boolean metadataFetched = false;
      if (canDelta) {
        long startUid = sinceUid.longValue() + 1L;
        // UIDFolder.LASTUID is the JavaMail sentinel (-1) that makes UID FETCH use "*" as the
        // upper bound; MAXUID bounds the actual 32-bit IMAP UID space.
        if (startUid >= 1L && startUid <= UIDFolder.MAXUID) {
          Message[] messagesByUid = uidFolder.getMessagesByUID(startUid, UIDFolder.LASTUID);
          if (messagesByUid != null) {
            for (Message message : messagesByUid) {
              if (message == null) {
                continue;
              }
              long uid = uidFolder.getUID(message);
              if (uid >= startUid) {
                candidates.add(new SyncCandidate(uid, message));
              }
            }
          }
        }
      } else if (exists > 0) {
        int startSeq = Math.max(1, exists - limit + 1);
        Message[] found = folder.getMessages(startSeq, exists);
        if (found != null && found.length > 0) {
          // Batch-fetch UID/FLAGS/RFC822.SIZE once so building the window does not issue one
          // FETCH per sequence number.
          fetchSyncMetadata(folder, found);
          metadataFetched = true;
          for (Message message : found) {
            if (message == null) {
              continue;
            }
            long uid = uidFolder.getUID(message);
            if (uid > 0L) {
              candidates.add(new SyncCandidate(uid, message));
            }
          }
        }
      }

      sortCandidatesByUid(candidates);
      processSyncCandidates(folder, candidates, limit, result, metadataFetched);

      JSONArray messagesJson = reverseJsonArray(result.messages);
      JSONArray skippedJson = new JSONArray();
      for (Long skipped : result.skippedUids) {
        put(skippedJson, skipped);
      }

      JSONObject body = new JSONObject();
      put(body, "ok", true);
      put(body, "count", messagesJson.length());
      put(body, "folder", target);
      put(body, "uidValidity", uidValidity);
      put(body, "delta", delta);
      put(body, "truncated", result.truncated);
      put(body, "skippedUids", skippedJson);
      put(body, "messages", messagesJson);
      return body;
    } finally {
      closeFolderQuietly(folder);
      closeStoreQuietly(store);
    }
  }

  private static JSONObject actionFlags(
      JSONObject payload, Secrets secrets, boolean allowLocalHosts) throws Exception {
    ImapConfig cfg = readImapConfig(payload, secrets, allowLocalHosts);
    long uid = requirePositiveUid(payload);
    JSONObject flagsObj = payload.optJSONObject("flags");
    if (flagsObj == null) {
      throw new ValidationException("Flags object is required.");
    }
    Boolean seen = optBoolean(flagsObj, "seen");
    Boolean flagged = optBoolean(flagsObj, "flagged");
    String target = optString(payload, "folder", "").trim();
    if (target.isEmpty()) {
      target = "INBOX";
    }

    Store store = null;
    Folder folder = null;
    try {
      store = connectImap(cfg, false, allowLocalHosts);
      folder = store.getFolder(target);
      if (folder == null) {
        throw new MessagingException("Folder not found: " + target);
      }
      folder.open(Folder.READ_WRITE);
      if (!(folder instanceof UIDFolder)) {
        throw new MessagingException("UID operations are not supported by this folder.");
      }
      Message message = ((UIDFolder) folder).getMessageByUID(uid);
      if (message == null) {
        throw new MessagingException("Message UID not found: " + uid);
      }
      if (seen != null) {
        message.setFlag(Flags.Flag.SEEN, seen.booleanValue());
      }
      if (flagged != null) {
        message.setFlag(Flags.Flag.FLAGGED, flagged.booleanValue());
      }
      JSONObject body = new JSONObject();
      put(body, "ok", true);
      put(body, "uid", uid);
      put(body, "folder", target);
      return body;
    } finally {
      closeFolderQuietly(folder);
      closeStoreQuietly(store);
    }
  }

  private static JSONObject actionMove(
      JSONObject payload, Secrets secrets, boolean allowLocalHosts) throws Exception {
    ImapConfig cfg = readImapConfig(payload, secrets, allowLocalHosts);
    long uid = requirePositiveUid(payload);
    String destination = optString(payload, "to", "").trim();
    if (destination.isEmpty()) {
      throw new ValidationException("Destination folder is required.");
    }
    String sourceName = optString(payload, "folder", "").trim();
    if (sourceName.isEmpty()) {
      sourceName = "INBOX";
    }

    Store store = null;
    Folder source = null;
    try {
      store = connectImap(cfg, false, allowLocalHosts);
      source = store.getFolder(sourceName);
      if (source == null) {
        throw new MessagingException("Folder not found: " + sourceName);
      }
      source.open(Folder.READ_WRITE);
      if (!(source instanceof IMAPFolder)) {
        throw new MessagingException("IMAP move is not supported by this folder.");
      }
      List<FolderEntry> entries = listAllFolders(store);
      String targetPath = resolveTargetFolderPath(entries, destination);
      if (targetPath == null || targetPath.isEmpty()) {
        targetPath = destination;
      }
      Folder target = store.getFolder(targetPath);
      if (target == null || !target.exists()) {
        throw new MessagingException("Target folder does not exist: " + targetPath);
      }
      Message message = ((UIDFolder) source).getMessageByUID(uid);
      if (message == null) {
        throw new MessagingException("Message UID not found: " + uid);
      }
      ((IMAPFolder) source).moveMessages(new Message[] {message}, target);

      JSONObject body = new JSONObject();
      put(body, "ok", true);
      put(body, "uid", uid);
      put(body, "movedTo", targetPath);
      return body;
    } finally {
      closeFolderQuietly(source);
      closeStoreQuietly(store);
    }
  }

  private static JSONObject actionAppend(
      JSONObject payload, Secrets secrets, boolean allowLocalHosts) throws Exception {
    ImapConfig cfg = readImapConfig(payload, secrets, allowLocalHosts);
    byte[] rawBytes;
    String rawBase64 = optString(payload, "rawBase64", "");
    if (!rawBase64.isEmpty()) {
      try {
        rawBytes = Base64.decode(rawBase64, Base64.DEFAULT);
      } catch (IllegalArgumentException e) {
        throw new ValidationException("Invalid rawBase64 content.");
      }
    } else {
      String rawText = optString(payload, "raw", "");
      if (rawText.isEmpty()) {
        throw new ValidationException("Raw message content is required.");
      }
      rawBytes = rawText.getBytes(StandardCharsets.UTF_8);
    }
    if (rawBytes.length == 0) {
      throw new ValidationException("Raw message content is required.");
    }
    if (rawBytes.length > MAX_APPEND_BYTES) {
      throw new ValidationException("Message exceeds the 20 MB IMAP APPEND limit.");
    }

    MimeMessage mime;
    try {
      mime = parseMimeMessage(rawBytes);
    } catch (MessagingException e) {
      throw new ValidationException("Invalid raw message content.");
    }

    List<String> flagSpecs = new ArrayList<String>();
    if (payload.has("flags") && !payload.isNull("flags")) {
      Object flagsValue = payload.opt("flags");
      if (!(flagsValue instanceof JSONArray)) {
        throw new ValidationException("flags must be an array of strings.");
      }
      JSONArray flagsArray = (JSONArray) flagsValue;
      for (int i = 0; i < flagsArray.length(); i++) {
        Object entry = flagsArray.opt(i);
        if (entry instanceof String) {
          flagSpecs.add((String) entry);
        }
      }
    }
    mime.setFlags(flagsFromSpecs(flagSpecs), true);

    String targetPath = appendMessageToImap(cfg, mime, cfg.folder, allowLocalHosts);
    JSONObject body = new JSONObject();
    put(body, "ok", true);
    put(body, "folder", targetPath);
    return body;
  }

  private static JSONObject actionSmtpSend(
      JSONObject payload, Secrets secrets, boolean allowLocalHosts) throws Exception {
    SmtpConfig cfg = readSmtpConfig(payload, secrets, allowLocalHosts);

    String fromRaw = optString(payload, "from", "").trim();
    if (fromRaw.isEmpty()) {
      fromRaw = cfg.username;
    }
    InternetAddress fromAddress = parseSingleAddress(fromRaw, "sender");

    List<String> toInput = readAddressInputList(payload, "to");
    if (toInput.isEmpty()) {
      throw new ValidationException("Missing SMTP recipients.");
    }
    InternetAddress[] toAddresses = parseAddresses(toInput, "recipient");
    List<String> ccInput = readAddressInputList(payload, "cc");
    InternetAddress[] ccAddresses =
        ccInput.isEmpty() ? null : parseAddresses(ccInput, "cc");
    List<String> bccInput = readAddressInputList(payload, "bcc");
    InternetAddress[] bccAddresses =
        bccInput.isEmpty() ? null : parseAddresses(bccInput, "bcc");

    String rawSubject = optString(payload, "subject", "");
    String subject = sanitizeHeaderValue(rawSubject);
    if (subject.isEmpty()) {
      subject = "(No Subject)";
    }
    String text = optString(payload, "text", "");
    String html = optString(payload, "html", "");
    boolean hasHtml = !html.isEmpty();

    List<AttachmentData> inlineAttachments = new ArrayList<AttachmentData>();
    List<AttachmentData> regularAttachments = new ArrayList<AttachmentData>();
    readAttachments(payload, hasHtml, inlineAttachments, regularAttachments);

    Properties props = buildSmtpProperties(cfg, allowLocalHosts);
    Session session = Session.getInstance(props);
    session.setDebug(false);

    MimeMessage message = new MimeMessage(session);
    message.setFrom(fromAddress);
    message.setRecipients(Message.RecipientType.TO, toAddresses);
    if (ccAddresses != null) {
      message.setRecipients(Message.RecipientType.CC, ccAddresses);
    }
    if (bccAddresses != null) {
      message.setRecipients(Message.RecipientType.BCC, bccAddresses);
    }
    message.setSubject(subject, "UTF-8");
    message.setSentDate(new Date());

    if (!hasHtml && regularAttachments.isEmpty()) {
      message.setText(text, "UTF-8", "plain");
    } else if (!hasHtml) {
      MimeMultipart mixed = new MimeMultipart("mixed");
      mixed.addBodyPart(createTextPart("plain", text));
      for (AttachmentData attachment : regularAttachments) {
        mixed.addBodyPart(createAttachmentPart(attachment, false));
      }
      message.setContent(mixed);
    } else {
      MimeBodyPart textPart = createTextPart("plain", text);
      MimeBodyPart htmlPart = createTextPart("html", html);
      MimeBodyPart htmlBranch;
      if (!inlineAttachments.isEmpty()) {
        MimeMultipart related = new MimeMultipart("related");
        related.addBodyPart(htmlPart);
        for (AttachmentData attachment : inlineAttachments) {
          related.addBodyPart(createAttachmentPart(attachment, true));
        }
        htmlBranch = new MimeBodyPart();
        htmlBranch.setContent(related);
      } else {
        htmlBranch = htmlPart;
      }
      MimeMultipart alternative = new MimeMultipart("alternative");
      alternative.addBodyPart(textPart);
      alternative.addBodyPart(htmlBranch);
      if (!regularAttachments.isEmpty()) {
        MimeMultipart mixed = new MimeMultipart("mixed");
        MimeBodyPart alternativePart = new MimeBodyPart();
        alternativePart.setContent(alternative);
        mixed.addBodyPart(alternativePart);
        for (AttachmentData attachment : regularAttachments) {
          mixed.addBodyPart(createAttachmentPart(attachment, false));
        }
        message.setContent(mixed);
      } else {
        message.setContent(alternative);
      }
    }

    message.saveChanges();
    String messageId = message.getMessageID();
    if (messageId == null) {
      messageId = "";
    }

    Transport transport = null;
    try {
      transport = session.getTransport(cfg.secure ? "smtps" : "smtp");
      transport.connect(cfg.host, cfg.port, cfg.username, cfg.password);
      Address[] recipients = message.getAllRecipients();
      transport.sendMessage(message, recipients);
    } finally {
      closeTransportQuietly(transport);
    }

    boolean sentCopyAppended = false;
    String sentCopyError = null;
    String sentCopyFolder = null;
    JSONObject appendToSent = payload.optJSONObject("appendToSent");
    if (appendToSent != null) {
      String appendHost = optString(appendToSent, "host", "");
      String appendUser = optString(appendToSent, "username", "");
      String appendPass = optString(appendToSent, "password", "");
      if (!appendHost.isEmpty() && !appendUser.isEmpty() && !appendPass.isEmpty()) {
        try {
          ImapConfig appendCfg = readAppendConfig(appendToSent, secrets, allowLocalHosts);
          ByteArrayOutputStream rawOut = new ByteArrayOutputStream();
          message.writeTo(rawOut);
          MimeMessage copy = parseMimeMessage(rawOut.toByteArray());
          Flags seen = new Flags();
          seen.add(Flags.Flag.SEEN);
          copy.setFlags(seen, true);
          sentCopyFolder =
              appendMessageToImap(appendCfg, copy, appendCfg.folder, allowLocalHosts);
          sentCopyAppended = true;
        } catch (Exception e) {
          sentCopyAppended = false;
          sentCopyFolder = null;
          sentCopyError = sanitizeException(e, secrets);
        }
      }
    }

    JSONObject body = new JSONObject();
    put(body, "ok", true);
    put(body, "messageId", messageId);
    put(body, "sentCopyAppended", sentCopyAppended);
    if (sentCopyError != null) {
      put(body, "sentCopyError", sentCopyError);
    }
    if (sentCopyFolder != null) {
      put(body, "sentCopyFolder", sentCopyFolder);
    }
    return body;
  }

  // ---------------------------------------------------------------------------------------------
  // IMAP connection, folder resolution and append helpers
  // ---------------------------------------------------------------------------------------------

  private static Store connectImap(ImapConfig cfg, boolean idle, boolean allowLocalHosts)
      throws MessagingException, ValidationException {
    Properties props =
        buildImapProperties(cfg.tls, cfg.proxy, idle, cfg.host, allowLocalHosts);
    Session session = Session.getInstance(props);
    session.setDebug(false);
    Store store = session.getStore(cfg.tls ? "imaps" : "imap");
    boolean connected = false;
    try {
      store.connect(cfg.host, cfg.port, cfg.username, cfg.password);
      connected = true;
      return store;
    } finally {
      if (!connected) {
        closeStoreQuietly(store);
      }
    }
  }

  private static Properties buildImapProperties(
      boolean tls, String proxy, boolean idle, String host, boolean allowLocalHosts)
      throws ValidationException {
    Properties props = new Properties();
    ProxyConfig parsedProxy = parseProxy(proxy);
    int readTimeout = idle ? IDLE_READ_TIMEOUT_MS : IMAP_READ_TIMEOUT_MS;
    boolean allowPlaintextLoopback = allowLocalHosts && isLoopbackHostname(host);
    String[] prefixes = new String[] {"mail.imap", "mail.imaps"};
    for (String prefix : prefixes) {
      props.setProperty(prefix + ".connectiontimeout", String.valueOf(IMAP_CONNECT_TIMEOUT_MS));
      props.setProperty(prefix + ".timeout", String.valueOf(readTimeout));
      props.setProperty(prefix + ".writetimeout", String.valueOf(IMAP_WRITE_TIMEOUT_MS));
      props.setProperty(prefix + ".peek", "true");
      props.setProperty(prefix + ".ssl.checkserveridentity", "true");
      applyProxyProperties(props, prefix, parsedProxy);
    }
    if (!tls) {
      props.setProperty("mail.imap.starttls.enable", "true");
      props.setProperty(
          "mail.imap.starttls.required", allowPlaintextLoopback ? "false" : "true");
    }
    props.setProperty("mail.debug", "false");
    return props;
  }

  private static List<FolderEntry> listAllFolders(Store store) throws MessagingException {
    List<FolderEntry> entries = new ArrayList<FolderEntry>();
    Folder root = store.getDefaultFolder();
    if (root == null) {
      return entries;
    }
    Folder[] folders = root.list("*");
    if (folders == null) {
      return entries;
    }
    for (Folder folder : folders) {
      if (folder == null) {
        continue;
      }
      String path = folder.getFullName();
      if (path == null) {
        path = "";
      }
      String name = folder.getName();
      if (name == null || name.isEmpty()) {
        name = path;
      }
      char separator = folder.getSeparator();
      String delimiter =
          (separator == '\0' || separator == Character.MAX_VALUE)
              ? "/"
              : String.valueOf(separator);
      String specialUse = inferSpecialUse(name, path, separator);
      entries.add(new FolderEntry(path, name, specialUse, delimiter));
    }
    return entries;
  }

  private static String appendMessageToImap(
      ImapConfig cfg,
      MimeMessage message,
      String requestedFolder,
      boolean allowLocalHosts)
      throws Exception {
    Store store = null;
    Folder target = null;
    try {
      store = connectImap(cfg, false, allowLocalHosts);
      List<FolderEntry> entries = listAllFolders(store);
      String requested = requestedFolder == null ? "" : requestedFolder.trim();
      String targetPath =
          resolveTargetFolderPath(entries, requested.isEmpty() ? "sent" : requested);
      if (targetPath == null || targetPath.isEmpty()) {
        targetPath = requested.isEmpty() ? "Sent" : requested;
      }
      target = store.getFolder(targetPath);
      if (target == null || !target.exists()) {
        throw new MessagingException("Folder not found: " + targetPath);
      }
      target.open(Folder.READ_WRITE);
      target.appendMessages(new Message[] {message});
      return targetPath;
    } finally {
      closeFolderQuietly(target);
      closeStoreQuietly(store);
    }
  }

  private static void sortCandidatesByUid(List<SyncCandidate> candidates) {
    Collections.sort(
        candidates,
        new Comparator<SyncCandidate>() {
          @Override
          public int compare(SyncCandidate left, SyncCandidate right) {
            if (left.uid < right.uid) {
              return -1;
            }
            if (left.uid > right.uid) {
              return 1;
            }
            return 0;
          }
        });
  }

  private static void fetchSyncMetadata(Folder folder, Message[] messages)
      throws MessagingException {
    if (messages == null || messages.length == 0) {
      return;
    }
    FetchProfile profile = new FetchProfile();
    profile.add(FetchProfile.Item.SIZE);
    profile.add(FetchProfile.Item.FLAGS);
    profile.add(UIDFolder.FetchProfileItem.UID);
    folder.fetch(messages, profile);
  }

  private static void processSyncCandidates(
      Folder folder,
      List<SyncCandidate> candidates,
      int limit,
      SyncBatchResult result,
      boolean metadataFetched)
      throws Exception {
    if (candidates.isEmpty()) {
      return;
    }
    int maxInspect = Math.min(candidates.size(), limit + MAX_SKIPPED_UIDS);
    List<SyncCandidate> inspect = candidates.subList(0, maxInspect);
    if (!metadataFetched) {
      Message[] batch = new Message[inspect.size()];
      for (int i = 0; i < inspect.size(); i++) {
        batch[i] = inspect.get(i).message;
      }
      fetchSyncMetadata(folder, batch);
    }

    for (SyncCandidate candidate : inspect) {
      if (result.messages.length() >= limit) {
        break;
      }
      Message message = candidate.message;
      long uid = candidate.uid;
      int remaining = MAX_SYNC_RAW_BYTES - result.syncedBytes;

      int knownSize = message.getSize();
      if (knownSize >= 0 && (long) knownSize > remaining) {
        markSyncSkipped(result, uid);
        if (result.skippedUids.size() >= MAX_SKIPPED_UIDS) {
          break;
        }
        continue;
      }

      JSONArray flagsJson = flagsToJson(message.getFlags());
      CappedByteArrayOutputStream out = new CappedByteArrayOutputStream(remaining);
      if (message instanceof IMAPMessage) {
        // Belt-and-braces alongside mail.imap.peek: never let a sync body fetch set \Seen.
        ((IMAPMessage) message).setPeek(true);
      }
      ((MimeMessage) message).writeTo(out);
      if (out.overflow() || out.sizeLong() > (long) remaining) {
        markSyncSkipped(result, uid);
        if (result.skippedUids.size() >= MAX_SKIPPED_UIDS) {
          break;
        }
        continue;
      }

      byte[] rawBytes = out.toByteArray();
      result.syncedBytes += rawBytes.length;
      JSONObject item = new JSONObject();
      put(item, "uid", uid);
      put(item, "flags", flagsJson);
      put(item, "rawBase64", Base64.encodeToString(rawBytes, Base64.NO_WRAP));
      put(result.messages, item);
    }
  }

  private static JSONArray reverseJsonArray(JSONArray source) {
    JSONArray reversed = new JSONArray();
    for (int i = source.length() - 1; i >= 0; i--) {
      put(reversed, source.opt(i));
    }
    return reversed;
  }

  private static void markSyncSkipped(SyncBatchResult result, long uid) {
    result.truncated = true;
    result.skippedUids.add(Long.valueOf(uid));
  }

  private static JSONArray flagsToJson(Flags flags) {
    JSONArray array = new JSONArray();
    if (flags == null) {
      return array;
    }
    if (flags.contains(Flags.Flag.SEEN)) {
      put(array, "\\Seen");
    }
    if (flags.contains(Flags.Flag.ANSWERED)) {
      put(array, "\\Answered");
    }
    if (flags.contains(Flags.Flag.FLAGGED)) {
      put(array, "\\Flagged");
    }
    if (flags.contains(Flags.Flag.DRAFT)) {
      put(array, "\\Draft");
    }
    if (flags.contains(Flags.Flag.DELETED)) {
      put(array, "\\Deleted");
    }
    if (flags.contains(Flags.Flag.RECENT)) {
      put(array, "\\Recent");
    }
    String[] userFlags = flags.getUserFlags();
    if (userFlags != null) {
      for (String userFlag : userFlags) {
        if (userFlag != null && !userFlag.isEmpty()) {
          put(array, userFlag);
        }
      }
    }
    return array;
  }

  private static Flags flagsFromSpecs(List<String> flagSpecs) {
    Flags flags = new Flags();
    boolean any = false;
    if (flagSpecs != null) {
      for (String spec : flagSpecs) {
        if (spec == null || !spec.matches("^\\\\[A-Za-z]+$")) {
          continue;
        }
        String lower = spec.toLowerCase(Locale.ROOT);
        if ("\\seen".equals(lower)) {
          flags.add(Flags.Flag.SEEN);
          any = true;
        } else if ("\\answered".equals(lower)) {
          flags.add(Flags.Flag.ANSWERED);
          any = true;
        } else if ("\\flagged".equals(lower)) {
          flags.add(Flags.Flag.FLAGGED);
          any = true;
        } else if ("\\draft".equals(lower)) {
          flags.add(Flags.Flag.DRAFT);
          any = true;
        } else if ("\\deleted".equals(lower)) {
          flags.add(Flags.Flag.DELETED);
          any = true;
        }
      }
    }
    if (!any) {
      flags.add(Flags.Flag.SEEN);
    }
    return flags;
  }

  private static String inferSpecialUse(String name, String path, char separator) {
    List<String> tokens = new ArrayList<String>();
    addFolderToken(tokens, name);
    addFolderToken(tokens, path);
    addFolderToken(tokens, lastSegment(path, '/'));
    addFolderToken(tokens, lastSegment(path, '\\'));
    addFolderToken(tokens, lastSegment(path, '.'));
    if (separator != '\0'
        && separator != Character.MAX_VALUE
        && separator != '/'
        && separator != '\\'
        && separator != '.') {
      addFolderToken(tokens, lastSegment(path, separator));
    }
    for (String token : tokens) {
      if ("inbox".equals(token) || "входящие".equals(token)) {
        return "\\Inbox";
      }
      if ("sent".equals(token)
          || "отправленные".equals(token)
          || "sent items".equals(token)
          || "sent messages".equals(token)
          || "sent mail".equals(token)) {
        return "\\Sent";
      }
      if ("drafts".equals(token) || "draft".equals(token) || "черновики".equals(token)) {
        return "\\Drafts";
      }
      if ("trash".equals(token)
          || "корзина".equals(token)
          || "удалённые".equals(token)
          || "удаленные".equals(token)
          || token.startsWith("deleted")) {
        return "\\Trash";
      }
      if ("junk".equals(token)
          || "spam".equals(token)
          || "спам".equals(token)
          || "junk e-mail".equals(token)
          || "junk email".equals(token)) {
        return "\\Junk";
      }
      if ("archive".equals(token) || "архив".equals(token)) {
        return "\\Archive";
      }
    }
    return null;
  }

  private static void addFolderToken(List<String> tokens, String value) {
    if (value == null) {
      return;
    }
    String normalized = value.trim().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
    if (!normalized.isEmpty() && !tokens.contains(normalized)) {
      tokens.add(normalized);
    }
  }

  private static String lastSegment(String path, char separator) {
    if (path == null || path.isEmpty()) {
      return path;
    }
    String value = path;
    while (value.length() > 1 && value.charAt(value.length() - 1) == separator) {
      value = value.substring(0, value.length() - 1);
    }
    int index = value.lastIndexOf(separator);
    if (index >= 0 && index + 1 < value.length()) {
      return value.substring(index + 1);
    }
    return value;
  }

  private static String resolveTargetFolderPath(List<FolderEntry> folders, String target) {
    String raw = target == null ? "" : target.trim();
    if (raw.isEmpty()) {
      return "Archive";
    }
    String lower = raw.toLowerCase(Locale.ROOT);
    String wantedSpecial = null;
    String fallback = null;
    if ("archive".equals(lower)) {
      wantedSpecial = "\\Archive";
      fallback = "Archive";
    } else if ("trash".equals(lower)) {
      wantedSpecial = "\\Trash";
      fallback = "Trash";
    } else if ("junk".equals(lower)) {
      wantedSpecial = "\\Junk";
      fallback = "Junk";
    } else if ("spam".equals(lower)) {
      wantedSpecial = "\\Junk";
      fallback = "Spam";
    } else if ("sent".equals(lower)) {
      wantedSpecial = "\\Sent";
      fallback = "Sent";
    } else if ("drafts".equals(lower)) {
      wantedSpecial = "\\Drafts";
      fallback = "Drafts";
    }
    if (wantedSpecial == null) {
      return raw;
    }
    for (FolderEntry entry : folders) {
      if (entry.specialUse != null && entry.specialUse.equalsIgnoreCase(wantedSpecial)) {
        return entry.path;
      }
    }
    for (FolderEntry entry : folders) {
      if (fallback.equalsIgnoreCase(entry.path) || fallback.equalsIgnoreCase(entry.name)) {
        return entry.path;
      }
    }
    return fallback;
  }

  // ---------------------------------------------------------------------------------------------
  // SMTP helpers
  // ---------------------------------------------------------------------------------------------

  private static Properties buildSmtpProperties(SmtpConfig cfg, boolean allowLocalHosts)
      throws ValidationException {
    Properties props = new Properties();
    ProxyConfig parsedProxy = parseProxy(cfg.proxy);
    boolean allowPlaintextLoopback = allowLocalHosts && isLoopbackHostname(cfg.host);
    String[] prefixes = new String[] {"mail.smtp", "mail.smtps"};
    for (String prefix : prefixes) {
      props.setProperty(prefix + ".host", cfg.host);
      props.setProperty(prefix + ".port", String.valueOf(cfg.port));
      props.setProperty(prefix + ".auth", "true");
      props.setProperty(prefix + ".connectiontimeout", String.valueOf(SMTP_CONNECT_TIMEOUT_MS));
      props.setProperty(prefix + ".timeout", String.valueOf(SMTP_READ_TIMEOUT_MS));
      props.setProperty(prefix + ".writetimeout", String.valueOf(SMTP_WRITE_TIMEOUT_MS));
      props.setProperty(prefix + ".ssl.enable", cfg.secure ? "true" : "false");
      props.setProperty(prefix + ".ssl.checkserveridentity", "true");
      props.setProperty(prefix + ".starttls.enable", cfg.secure ? "false" : "true");
      props.setProperty(
          prefix + ".starttls.required",
          (!cfg.secure && !allowPlaintextLoopback) ? "true" : "false");
      applyProxyProperties(props, prefix, parsedProxy);
    }
    props.setProperty("mail.debug", "false");
    return props;
  }

  private static MimeBodyPart createTextPart(String subtype, String content)
      throws MessagingException {
    MimeBodyPart part = new MimeBodyPart();
    part.setText(content == null ? "" : content, "UTF-8", subtype);
    return part;
  }

  private static MimeBodyPart createAttachmentPart(AttachmentData attachment, boolean inline)
      throws MessagingException {
    MimeBodyPart part = new MimeBodyPart();
    ByteArrayDataSource dataSource =
        new ByteArrayDataSource(attachment.content, attachment.contentType);
    part.setDataHandler(new DataHandler(dataSource));
    part.setFileName(attachment.filename);
    part.setDisposition(inline ? Part.INLINE : Part.ATTACHMENT);
    if (inline) {
      part.setContentID("<" + attachment.cid + ">");
    }
    return part;
  }

  private static void readAttachments(
      JSONObject payload,
      boolean hasHtml,
      List<AttachmentData> inlineAttachments,
      List<AttachmentData> regularAttachments)
      throws ValidationException {
    if (!payload.has("attachments") || payload.isNull("attachments")) {
      return;
    }
    Object rawAttachments = payload.opt("attachments");
    if (!(rawAttachments instanceof JSONArray)) {
      throw new ValidationException("attachments must be an array.");
    }
    JSONArray attachments = (JSONArray) rawAttachments;
    if (attachments.length() > MAX_ATTACHMENTS) {
      throw new ValidationException("Too many attachments (max 50).");
    }
    long totalAttachmentBytes = 0L;
    for (int i = 0; i < attachments.length(); i++) {
      Object entry = attachments.opt(i);
      if (!(entry instanceof JSONObject)) {
        continue;
      }
      JSONObject attachment = (JSONObject) entry;
      String contentBase64 = optString(attachment, "contentBase64", "");
      if (contentBase64.isEmpty()) {
        continue;
      }
      long estimatedBytes = estimateBase64DecodedBytes(contentBase64);
      if (estimatedBytes > MAX_TOTAL_ATTACHMENT_BYTES - totalAttachmentBytes) {
        throw new ValidationException("Attachments exceed the 25 MB total limit.");
      }
      byte[] content;
      try {
        content = Base64.decode(contentBase64, Base64.DEFAULT);
      } catch (IllegalArgumentException e) {
        throw new ValidationException("Invalid attachment content (base64).");
      }
      totalAttachmentBytes += content.length;
      if (totalAttachmentBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
        throw new ValidationException("Attachments exceed the 25 MB total limit.");
      }
      String filename = sanitizeFilename(optString(attachment, "filename", ""));
      String contentType = sanitizeHeaderValue(optString(attachment, "contentType", ""));
      if (contentType.isEmpty()) {
        contentType = "application/octet-stream";
      }
      String cid = sanitizeCid(optString(attachment, "cid", ""));
      AttachmentData data = new AttachmentData(content, filename, contentType, cid);
      if (hasHtml && !cid.isEmpty()) {
        inlineAttachments.add(data);
      } else {
        regularAttachments.add(data);
      }
    }
  }

  private static long estimateBase64DecodedBytes(String value) {
    long chars = 0L;
    int trailingPadding = 0;
    for (int i = 0; i < value.length(); i++) {
      char ch = value.charAt(i);
      if (ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t') {
        continue;
      }
      chars++;
      if (ch == '=') {
        trailingPadding++;
      } else {
        trailingPadding = 0;
      }
    }
    long dataChars = Math.max(0L, chars - trailingPadding);
    long estimate = (dataChars / 4L) * 3L;
    long remainder = dataChars % 4L;
    if (remainder == 2L) {
      estimate += 1L;
    } else if (remainder == 3L) {
      estimate += 2L;
    } else if (remainder == 1L) {
      estimate += 1L;
    }
    return estimate;
  }

  private static InternetAddress parseSingleAddress(String raw, String label)
      throws ValidationException {
    String cleaned = sanitizeHeaderValue(raw);
    if (cleaned.isEmpty()) {
      throw new ValidationException("Invalid " + label + " address.");
    }
    try {
      InternetAddress[] parsed = InternetAddress.parse(cleaned, true);
      if (parsed == null || parsed.length != 1) {
        throw new ValidationException("Invalid " + label + " address.");
      }
      return parsed[0];
    } catch (AddressException e) {
      throw new ValidationException("Invalid " + label + " address.");
    }
  }

  private static InternetAddress[] parseAddresses(List<String> values, String label)
      throws ValidationException {
    StringBuilder joined = new StringBuilder();
    for (String value : values) {
      String cleaned = sanitizeHeaderValue(value);
      if (cleaned.isEmpty()) {
        continue;
      }
      if (joined.length() > 0) {
        joined.append(", ");
      }
      joined.append(cleaned);
    }
    if (joined.length() == 0) {
      throw new ValidationException("Invalid " + label + " address.");
    }
    try {
      InternetAddress[] parsed = InternetAddress.parse(joined.toString(), true);
      if (parsed == null || parsed.length == 0) {
        throw new ValidationException("Invalid " + label + " address.");
      }
      return parsed;
    } catch (AddressException e) {
      throw new ValidationException("Invalid " + label + " address.");
    }
  }

  private static List<String> readAddressInputList(JSONObject payload, String key)
      throws ValidationException {
    List<String> values = new ArrayList<String>();
    if (!payload.has(key) || payload.isNull(key)) {
      return values;
    }
    Object raw = payload.opt(key);
    if (!(raw instanceof JSONArray)) {
      throw new ValidationException("Field '" + key + "' must be an array.");
    }
    JSONArray array = (JSONArray) raw;
    for (int i = 0; i < array.length(); i++) {
      Object entry = array.opt(i);
      if (entry == null || entry == JSONObject.NULL) {
        continue;
      }
      if (entry instanceof String) {
        values.add((String) entry);
      } else if (entry instanceof Number || entry instanceof Boolean) {
        values.add(String.valueOf(entry));
      }
    }
    return values;
  }

  private static String sanitizeHeaderValue(String raw) {
    if (raw == null) {
      return "";
    }
    return raw.replaceAll("[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]", "").trim();
  }

  private static String sanitizeFilename(String raw) {
    if (raw == null) {
      return "attachment";
    }
    StringBuilder builder = new StringBuilder();
    for (int i = 0; i < raw.length(); i++) {
      char ch = raw.charAt(i);
      if (ch <= 0x1f
          || (ch >= 0x7f && ch <= 0x9f)
          || ch == '\u2028'
          || ch == '\u2029'
          || ch == '/'
          || ch == '\\'
          || ch == '"'
          || ch == '\'') {
        continue;
      }
      builder.append(ch);
    }
    String cleaned = builder.toString().replaceAll("\\.{2,}", ".").trim();
    if (cleaned.isEmpty() || cleaned.matches("\\.+")) {
      return "attachment";
    }
    if (cleaned.length() > 255) {
      int end = 255;
      if (Character.isHighSurrogate(cleaned.charAt(end - 1))) {
        end--;
      }
      cleaned = cleaned.substring(0, end).trim();
    }
    if (cleaned.isEmpty() || cleaned.matches("\\.+")) {
      return "attachment";
    }
    return cleaned;
  }

  private static String sanitizeCid(String raw) {
    if (raw == null) {
      return "";
    }
    StringBuilder builder = new StringBuilder();
    for (int i = 0; i < raw.length(); i++) {
      char ch = raw.charAt(i);
      if (ch == '<'
          || ch == '>'
          || Character.isWhitespace(ch)
          || ch <= 0x1f
          || (ch >= 0x7f && ch <= 0x9f)
          || ch == '\u2028'
          || ch == '\u2029') {
        continue;
      }
      builder.append(ch);
      if (builder.length() >= 255) {
        break;
      }
    }
    return builder.toString();
  }

  private static MimeMessage parseMimeMessage(byte[] rawBytes) throws MessagingException {
    Properties empty = new Properties();
    empty.setProperty("mail.debug", "false");
    Session session = Session.getInstance(empty);
    session.setDebug(false);
    return new MimeMessage(session, new ByteArrayInputStream(rawBytes));
  }

  // ---------------------------------------------------------------------------------------------
  // IDLE stream
  // ---------------------------------------------------------------------------------------------

  private static void runIdle(
      WebView webView,
      String requestId,
      String payloadJson,
      IdleStream handle,
      boolean allowLocalHosts) {
    Secrets secrets = new Secrets();
    long deadlineNanos = System.nanoTime() + IDLE_ROTATE_NANOS;
    boolean rotationEventSent = false;
    try {
      if (handle.isStopped()) {
        return;
      }
      JSONObject payload = parsePayload(payloadJson);
      Secrets.collect(payload, secrets);
      IdleConfig cfg = readIdleConfig(payload, secrets, allowLocalHosts);
      if (handle.isStopped()) {
        return;
      }
      if (handle.isRotating()) {
        rotationEventSent = true;
        emitEvent(webView, requestId, "rotate", rotateData());
        return;
      }
      final IdleStream scheduledHandle = handle;
      ScheduledFuture<?> rotationFuture;
      try {
        rotationFuture =
            WATCHDOG.schedule(
                new Runnable() {
                  @Override
                  public void run() {
                    scheduledHandle.requestRotation();
                  }
                },
                IDLE_ROTATE_MS,
                TimeUnit.MILLISECONDS);
      } catch (RejectedExecutionException e) {
        throw new MessagingException("Native mail engine is shutting down.");
      }
      handle.setRotationFuture(rotationFuture);

      Properties props =
          buildImapProperties(cfg.tls, cfg.proxy, true, cfg.host, allowLocalHosts);
      Session session = Session.getInstance(props);
      session.setDebug(false);
      Store store = session.getStore(cfg.tls ? "imaps" : "imap");
      handle.attachStore(store);
      if (handle.isStopped() || handle.isRotating()) {
        if (!handle.isStopped() && handle.isRotating()) {
          rotationEventSent = true;
          emitEvent(webView, requestId, "rotate", rotateData());
        }
        return;
      }
      store.connect(cfg.host, cfg.port, cfg.username, cfg.password);
      if (handle.isStopped() || handle.isRotating()) {
        if (!handle.isStopped() && handle.isRotating()) {
          rotationEventSent = true;
          emitEvent(webView, requestId, "rotate", rotateData());
        }
        return;
      }
      Folder folder = store.getFolder(cfg.mailbox);
      if (folder == null) {
        throw new MessagingException("Folder not found: " + cfg.mailbox);
      }
      handle.attachFolder(folder);
      if (handle.isStopped() || handle.isRotating()) {
        if (!handle.isStopped() && handle.isRotating()) {
          rotationEventSent = true;
          emitEvent(webView, requestId, "rotate", rotateData());
        }
        return;
      }
      folder.open(Folder.READ_ONLY);
      if (handle.isStopped()) {
        return;
      }
      if (handle.isRotating() || isRotationDue(deadlineNanos)) {
        rotationEventSent = true;
        emitEvent(webView, requestId, "rotate", rotateData());
        return;
      }
      if (!(folder instanceof IMAPFolder)) {
        throw new MessagingException("IMAP IDLE is not supported by this mailbox.");
      }
      IMAPFolder imapFolder = (IMAPFolder) folder;
      if (!supportsIdle(imapFolder)) {
        emitEvent(webView, requestId, "error", errorData("IMAP server does not support IDLE."));
        return;
      }
      int lastCount = folder.getMessageCount();
      JSONObject connectedData = new JSONObject();
      put(connectedData, "mailbox", cfg.mailbox);
      put(connectedData, "exists", lastCount);
      emitEvent(webView, requestId, "connected", connectedData);

      int fastReturns = 0;
      while (true) {
        if (handle.isStopped()) {
          break;
        }
        if (handle.isRotating() || isRotationDue(deadlineNanos)) {
          rotationEventSent = true;
          emitEvent(webView, requestId, "rotate", rotateData());
          break;
        }
        long idleStart = System.nanoTime();
        try {
          // idle(true) returns after one notification, unlike idle() which keeps the IDLE
          // command open across notifications and would delay JS events until close/rotation.
          imapFolder.idle(true);
        } catch (Exception e) {
          if (handle.isStopped()) {
            break;
          }
          if (handle.isRotating()
              || isRotationDue(deadlineNanos)
              || isSocketTimeout(e)) {
            rotationEventSent = true;
            emitEvent(webView, requestId, "rotate", rotateData());
            break;
          }
          emitEvent(webView, requestId, "error", errorData(sanitizeException(e, secrets)));
          break;
        }
        if (handle.isStopped()) {
          break;
        }
        if (handle.isRotating() || isRotationDue(deadlineNanos)) {
          rotationEventSent = true;
          emitEvent(webView, requestId, "rotate", rotateData());
          break;
        }
        if (!folder.isOpen()) {
          emitEvent(webView, requestId, "error", errorData("IMAP mailbox connection was closed."));
          break;
        }
        int count;
        try {
          count = folder.getMessageCount();
        } catch (Exception e) {
          if (handle.isStopped()) {
            break;
          }
          if (handle.isRotating()
              || isRotationDue(deadlineNanos)
              || isSocketTimeout(e)) {
            rotationEventSent = true;
            emitEvent(webView, requestId, "rotate", rotateData());
            break;
          }
          emitEvent(webView, requestId, "error", errorData(sanitizeException(e, secrets)));
          break;
        }
        if (count != lastCount) {
          if (count > lastCount) {
            JSONObject existsData = new JSONObject();
            put(existsData, "path", cfg.mailbox);
            put(existsData, "count", count);
            put(existsData, "prevCount", lastCount);
            put(existsData, "newMessages", Math.max(0, count - lastCount));
            put(existsData, "at", isoNowUtc());
            emitEvent(webView, requestId, "exists", existsData);
          }
          lastCount = count;
          fastReturns = 0;
        } else {
          long idleDurationMs = (System.nanoTime() - idleStart) / 1000000L;
          if (idleDurationMs < 100L) {
            fastReturns++;
            if (fastReturns >= 5) {
              emitEvent(
                  webView,
                  requestId,
                  "error",
                  errorData("IMAP server does not support IDLE."));
              break;
            }
          } else {
            fastReturns = 0;
          }
        }
      }
    } catch (ValidationException e) {
      if (!handle.isStopped()) {
        if (handle.isRotating() || isRotationDue(deadlineNanos)) {
          if (!rotationEventSent) {
            emitEvent(webView, requestId, "rotate", rotateData());
          }
        } else {
          emitEvent(webView, requestId, "error", errorData(sanitizeText(e.getMessage(), secrets)));
        }
      }
    } catch (Exception e) {
      if (!handle.isStopped()) {
        if (handle.isRotating() || isRotationDue(deadlineNanos)) {
          if (!rotationEventSent) {
            emitEvent(webView, requestId, "rotate", rotateData());
          }
        } else {
          emitEvent(webView, requestId, "error", errorData(sanitizeException(e, secrets)));
        }
      }
    } finally {
      handle.cancelRotation();
      handle.closeResources();
      IDLE_STREAMS.remove(requestId, handle);
      emitEvent(webView, requestId, "close", new JSONObject());
    }
  }

  private static boolean supportsIdle(IMAPFolder folder) throws MessagingException {
    Store store = folder.getStore();
    if (!(store instanceof IMAPStore)) {
      return false;
    }
    return ((IMAPStore) store).hasCapability("IDLE");
  }

  private static boolean isRotationDue(long deadlineNanos) {
    return System.nanoTime() - deadlineNanos >= 0L;
  }

  private static boolean isSocketTimeout(Throwable throwable) {
    Throwable current = throwable;
    int depth = 0;
    while (current != null && depth < 8) {
      if (current instanceof SocketTimeoutException) {
        return true;
      }
      current = current.getCause();
      depth++;
    }
    return false;
  }

  private static String isoNowUtc() {
    SimpleDateFormat formatter =
        new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
    formatter.setTimeZone(TimeZone.getTimeZone("UTC"));
    return formatter.format(new Date());
  }

  private static JSONObject rotateData() {
    JSONObject data = new JSONObject();
    put(data, "reason", "session_timeout");
    return data;
  }

  private static final class IdleStream {
    private volatile boolean stopped;
    private volatile boolean rotating;
    private Store store;
    private Folder folder;
    private ScheduledFuture<?> rotationFuture;

    boolean isStopped() {
      return stopped;
    }

    boolean isRotating() {
      return rotating;
    }

    synchronized void setRotationFuture(ScheduledFuture<?> future) {
      rotationFuture = future;
      if (future != null && (stopped || rotating)) {
        future.cancel(false);
      }
    }

    void cancelRotation() {
      ScheduledFuture<?> future;
      synchronized (this) {
        future = rotationFuture;
        rotationFuture = null;
      }
      if (future != null) {
        try {
          future.cancel(false);
        } catch (RuntimeException ignored) {
          // Best-effort cancellation of a scheduled rotation.
        }
      }
    }

    synchronized void attachStore(Store value) {
      if (stopped || rotating) {
        closeStoreQuietly(value);
        return;
      }
      store = value;
    }

    synchronized void attachFolder(Folder value) {
      if (stopped || rotating) {
        closeFolderQuietly(value);
        Store currentStore = store;
        store = null;
        closeStoreQuietly(currentStore);
        return;
      }
      folder = value;
    }

    void stop() {
      synchronized (this) {
        if (stopped) {
          return;
        }
        stopped = true;
      }
      cancelRotation();
      closeResourcesAsync();
    }

    void requestRotation() {
      synchronized (this) {
        if (stopped || rotating) {
          return;
        }
        rotating = true;
      }
      closeResourcesAsync();
    }

    private void closeResourcesAsync() {
      Thread closer =
          new Thread(
              new Runnable() {
                @Override
                public void run() {
                  closeResources();
                }
              },
              "OmniMailNativeMail-closer");
      closer.setDaemon(true);
      try {
        closer.start();
      } catch (RuntimeException e) {
        closeResources();
      }
    }

    synchronized void closeResources() {
      Folder currentFolder = folder;
      folder = null;
      Store currentStore = store;
      store = null;
      if (currentFolder != null) {
        closeFolderQuietly(currentFolder);
      }
      if (currentStore != null) {
        closeStoreQuietly(currentStore);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Configuration parsing and validation
  // ---------------------------------------------------------------------------------------------

  private static ImapConfig readImapConfig(
      JSONObject payload, Secrets secrets, boolean allowLocalHosts) throws ValidationException {
    ImapConfig cfg = new ImapConfig();
    cfg.host = requireHost(payload, allowLocalHosts);
    cfg.port = readPort(payload, "port", 993);
    Boolean tlsValue = optBoolean(payload, "tls");
    cfg.tls = tlsValue == null ? true : tlsValue.booleanValue();
    cfg.username = optString(payload, "username", "");
    cfg.password = optString(payload, "password", "");
    cfg.proxy = optString(payload, "proxy", "");
    cfg.folder = optString(payload, "folder", "");
    secrets.addCredentials(cfg.username, cfg.password, cfg.proxy);
    if (cfg.username.isEmpty() || cfg.password.isEmpty()) {
      throw new ValidationException("Username and password/app-password are required.");
    }
    return cfg;
  }

  private static ImapConfig readAppendConfig(
      JSONObject payload, Secrets secrets, boolean allowLocalHosts) throws ValidationException {
    ImapConfig cfg = new ImapConfig();
    cfg.host = requireHost(payload, allowLocalHosts);
    cfg.port = readPort(payload, "port", 993);
    Boolean tlsValue = optBoolean(payload, "tls");
    cfg.tls = tlsValue == null ? true : tlsValue.booleanValue();
    cfg.username = optString(payload, "username", "");
    cfg.password = optString(payload, "password", "");
    cfg.proxy = optString(payload, "proxy", "");
    cfg.folder = optString(payload, "folder", "");
    secrets.addCredentials(cfg.username, cfg.password, cfg.proxy);
    if (cfg.username.isEmpty() || cfg.password.isEmpty()) {
      throw new ValidationException("Username and password/app-password are required.");
    }
    return cfg;
  }

  private static IdleConfig readIdleConfig(
      JSONObject payload, Secrets secrets, boolean allowLocalHosts) throws ValidationException {
    IdleConfig cfg = new IdleConfig();
    cfg.host = requireHost(payload, allowLocalHosts);
    cfg.port = readPort(payload, "port", 993);
    Boolean secureValue = optBoolean(payload, "secure");
    cfg.tls = secureValue == null ? true : secureValue.booleanValue();
    String user = optString(payload, "user", "");
    if (user.trim().isEmpty()) {
      String fallbackUser = optString(payload, "username", "");
      if (!fallbackUser.trim().isEmpty()) {
        user = fallbackUser;
      }
    }
    String pass = optString(payload, "pass", "");
    if (pass.isEmpty()) {
      String fallbackPass = optString(payload, "password", "");
      if (!fallbackPass.isEmpty()) {
        pass = fallbackPass;
      }
    }
    String mailbox = optString(payload, "mailbox", "").trim();
    if (mailbox.isEmpty()) {
      mailbox = "INBOX";
    }
    cfg.mailbox = mailbox;
    cfg.proxy = optString(payload, "proxy", "");
    cfg.username = user.trim();
    cfg.password = pass;
    secrets.addCredentials(cfg.username, cfg.password, cfg.proxy);
    if (cfg.username.isEmpty() || cfg.password.isEmpty()) {
      throw new ValidationException("IMAP username and password/app-password are required.");
    }
    return cfg;
  }

  private static SmtpConfig readSmtpConfig(
      JSONObject payload, Secrets secrets, boolean allowLocalHosts) throws ValidationException {
    SmtpConfig cfg = new SmtpConfig();
    cfg.host = requireHost(payload, allowLocalHosts);
    cfg.port = readPort(payload, "port", 465);
    Boolean secureValue = optBoolean(payload, "secure");
    cfg.secure = secureValue == null ? cfg.port == 465 : secureValue.booleanValue();
    cfg.username = optString(payload, "username", "");
    cfg.password = optString(payload, "password", "");
    cfg.proxy = optString(payload, "proxy", "");
    secrets.addCredentials(cfg.username, cfg.password, cfg.proxy);
    if (cfg.username.isEmpty() || cfg.password.isEmpty()) {
      throw new ValidationException("Missing SMTP credentials.");
    }
    return cfg;
  }

  private static String requireHost(JSONObject payload, boolean allowLocalHosts)
      throws ValidationException {
    String host = optString(payload, "host", "").trim();
    if (host.isEmpty() || host.length() > 255) {
      throw new ValidationException("Invalid mail server hostname.");
    }
    for (int i = 0; i < host.length(); i++) {
      char ch = host.charAt(i);
      if (Character.isWhitespace(ch)
          || ch <= 0x1f
          || ch == 0x7f
          || ch == '/'
          || ch == '\\'
          || ch == '@'
          || ch == '?'
          || ch == '#') {
        throw new ValidationException("Invalid mail server hostname.");
      }
    }
    validateExternalHost(host, allowLocalHosts);
    return host;
  }

  private static void validateExternalHost(String host, boolean allowLocalHosts)
      throws ValidationException {
    String clean = host.trim().toLowerCase(Locale.ROOT);
    if (clean.startsWith("[") && clean.endsWith("]") && clean.length() > 2) {
      clean = clean.substring(1, clean.length() - 1);
    }
    if (clean.isEmpty()) {
      throw new ValidationException("Invalid mail server hostname.");
    }
    if (isLoopbackHostname(clean)) {
      if (allowLocalHosts) {
        return;
      }
      throw blockedHostException();
    }
    if ("metadata.google.internal".equals(clean)
        || clean.endsWith(".internal")
        || clean.endsWith(".local")) {
      throw blockedHostException();
    }
    if (isIpv4Literal(clean)) {
      byte[] bytes = parseIpv4Literal(clean);
      if (bytes == null) {
        throw new ValidationException("Invalid mail server hostname.");
      }
      if (!isPublicIpv4(bytes)) {
        throw blockedHostException();
      }
      return;
    }
    if (clean.indexOf(':') >= 0) {
      byte[] bytes = parseIpv6Literal(clean);
      if (bytes == null) {
        throw new ValidationException("Invalid mail server hostname.");
      }
      if (!isPublicIpv6(bytes)) {
        throw blockedHostException();
      }
      return;
    }
    InetAddress[] addresses;
    try {
      addresses = InetAddress.getAllByName(clean);
    } catch (UnknownHostException e) {
      throw new ValidationException("Mail server hostname could not be resolved.");
    }
    if (addresses == null || addresses.length == 0) {
      throw new ValidationException("Mail server hostname could not be resolved.");
    }
    for (InetAddress address : addresses) {
      if (address == null || !isPublicAddress(address)) {
        throw blockedHostException();
      }
    }
  }

  private static boolean isLoopbackHostname(String host) {
    if (host == null) {
      return false;
    }
    String clean = host.trim().toLowerCase(Locale.ROOT);
    if (clean.startsWith("[") && clean.endsWith("]") && clean.length() > 2) {
      clean = clean.substring(1, clean.length() - 1);
    }
    return "localhost".equals(clean)
        || "127.0.0.1".equals(clean)
        || "::1".equals(clean)
        || clean.endsWith(".localhost");
  }

  private static ValidationException blockedHostException() {
    return new ValidationException(
        "Private, loopback, or cloud metadata hosts are blocked for mail connections.");
  }

  private static boolean isIpv4Literal(String value) {
    int dots = 0;
    for (int i = 0; i < value.length(); i++) {
      char ch = value.charAt(i);
      if (ch == '.') {
        dots++;
      } else if (ch < '0' || ch > '9') {
        return false;
      }
    }
    return dots == 3;
  }

  private static byte[] parseIpv4Literal(String value) {
    String[] parts = value.split("\\.", -1);
    if (parts.length != 4) {
      return null;
    }
    byte[] result = new byte[4];
    for (int i = 0; i < 4; i++) {
      String part = parts[i];
      if (part.isEmpty() || part.length() > 3) {
        return null;
      }
      // Leading zeros are rejected so octal/ambiguous IPv4 notations cannot bypass the checks.
      if (part.length() > 1 && part.charAt(0) == '0') {
        return null;
      }
      int number = 0;
      for (int j = 0; j < part.length(); j++) {
        char ch = part.charAt(j);
        if (ch < '0' || ch > '9') {
          return null;
        }
        number = number * 10 + (ch - '0');
      }
      if (number > 255) {
        return null;
      }
      result[i] = (byte) number;
    }
    return result;
  }

  private static boolean isPublicIpv4(byte[] bytes) {
    if (bytes == null || bytes.length != 4) {
      return false;
    }
    int a = bytes[0] & 0xff;
    int b = bytes[1] & 0xff;
    if (a == 0 || a == 10 || a == 127) {
      return false;
    }
    if (a == 169 && b == 254) {
      return false;
    }
    if (a == 172 && b >= 16 && b <= 31) {
      return false;
    }
    if (a == 192 && b == 168) {
      return false;
    }
    if (a == 100 && b >= 64 && b <= 127) {
      return false;
    }
    return a < 224;
  }

  private static byte[] parseIpv6Literal(String value) {
    if (value == null || value.length() < 2 || value.indexOf(':') < 0) {
      return null;
    }
    for (int i = 0; i < value.length(); i++) {
      char ch = value.charAt(i);
      boolean allowed =
          (ch >= '0' && ch <= '9')
              || (ch >= 'a' && ch <= 'f')
              || (ch >= 'A' && ch <= 'F')
              || ch == ':'
              || ch == '.';
      if (!allowed) {
        return null;
      }
    }
    int compression = value.indexOf("::");
    if (compression >= 0 && value.indexOf("::", compression + 1) >= 0) {
      return null;
    }
    boolean compressed = compression >= 0;
    String leftPart = compressed ? value.substring(0, compression) : value;
    String rightPart = compressed ? value.substring(compression + 2) : "";
    List<Integer> left = parseIpv6Groups(leftPart, !compressed);
    List<Integer> right = parseIpv6Groups(rightPart, compressed);
    if (left == null || right == null) {
      return null;
    }
    if (!compressed) {
      if (left.size() != 8) {
        return null;
      }
      byte[] bytes = new byte[16];
      for (int i = 0; i < left.size(); i++) {
        writeIpv6Group(bytes, i, left.get(i).intValue());
      }
      return bytes;
    }
    int totalGroups = left.size() + right.size();
    if (totalGroups > 7) {
      return null;
    }
    byte[] bytes = new byte[16];
    for (int i = 0; i < left.size(); i++) {
      writeIpv6Group(bytes, i, left.get(i).intValue());
    }
    int rightStart = 8 - right.size();
    for (int i = 0; i < right.size(); i++) {
      writeIpv6Group(bytes, rightStart + i, right.get(i).intValue());
    }
    return bytes;
  }

  private static List<Integer> parseIpv6Groups(String part, boolean allowIpv4Tail) {
    List<Integer> groups = new ArrayList<Integer>();
    if (part.isEmpty()) {
      return groups;
    }
    String[] pieces = part.split(":", -1);
    for (int i = 0; i < pieces.length; i++) {
      String piece = pieces[i];
      if (piece.isEmpty()) {
        return null;
      }
      if (piece.indexOf('.') >= 0) {
        if (!allowIpv4Tail || i != pieces.length - 1) {
          return null;
        }
        byte[] ipv4 = parseIpv4Literal(piece);
        if (ipv4 == null) {
          return null;
        }
        groups.add(Integer.valueOf(((ipv4[0] & 0xff) << 8) | (ipv4[1] & 0xff)));
        groups.add(Integer.valueOf(((ipv4[2] & 0xff) << 8) | (ipv4[3] & 0xff)));
        continue;
      }
      if (piece.length() > 4) {
        return null;
      }
      int group = 0;
      for (int j = 0; j < piece.length(); j++) {
        int digit = Character.digit(piece.charAt(j), 16);
        if (digit < 0) {
          return null;
        }
        group = (group << 4) | digit;
      }
      groups.add(Integer.valueOf(group));
    }
    return groups;
  }

  private static void writeIpv6Group(byte[] bytes, int index, int group) {
    bytes[index * 2] = (byte) ((group >> 8) & 0xff);
    bytes[index * 2 + 1] = (byte) (group & 0xff);
  }

  private static boolean isPublicIpv6(byte[] bytes) {
    if (bytes == null || bytes.length != 16) {
      return false;
    }
    boolean zeroPrefix = true;
    for (int i = 0; i < 10; i++) {
      if (bytes[i] != 0) {
        zeroPrefix = false;
        break;
      }
    }
    if (zeroPrefix && (bytes[10] & 0xff) == 0xff && (bytes[11] & 0xff) == 0xff) {
      byte[] mapped = new byte[] {bytes[12], bytes[13], bytes[14], bytes[15]};
      return isPublicIpv4(mapped);
    }
    boolean shortPrefixZero = true;
    for (int i = 0; i < 12; i++) {
      if (bytes[i] != 0) {
        shortPrefixZero = false;
        break;
      }
    }
    if (shortPrefixZero) {
      // Covers ::, ::1 and deprecated IPv4-compatible addresses.
      return false;
    }
    int first = bytes[0] & 0xff;
    int second = bytes[1] & 0xff;
    if (first == 0xfe && (second & 0xc0) == 0x80) {
      return false;
    }
    if ((first & 0xfe) == 0xfc) {
      return false;
    }
    return first != 0xff;
  }

  private static boolean isPublicAddress(InetAddress address) {
    byte[] bytes = address.getAddress();
    if (bytes == null) {
      return false;
    }
    if (bytes.length == 4) {
      return isPublicIpv4(bytes);
    }
    if (bytes.length == 16) {
      return isPublicIpv6(bytes);
    }
    return false;
  }

  private static int readPort(JSONObject payload, String key, int defaultPort)
      throws ValidationException {
    if (!payload.has(key) || payload.isNull(key)) {
      return defaultPort;
    }
    Object raw = payload.opt(key);
    if (raw instanceof String && ((String) raw).trim().isEmpty()) {
      return defaultPort;
    }
    if (raw instanceof Number && ((Number) raw).doubleValue() == 0d) {
      return defaultPort;
    }
    double value;
    if (raw instanceof Number) {
      value = ((Number) raw).doubleValue();
    } else if (raw instanceof String) {
      try {
        value = Double.parseDouble(((String) raw).trim());
      } catch (NumberFormatException e) {
        throw new ValidationException("Port must be between 1 and 65535.");
      }
    } else {
      throw new ValidationException("Port must be between 1 and 65535.");
    }
    if (Double.isNaN(value)
        || Double.isInfinite(value)
        || value != Math.rint(value)
        || value < 1d
        || value > 65535d) {
      throw new ValidationException("Port must be between 1 and 65535.");
    }
    return (int) value;
  }

  private static Boolean optBoolean(JSONObject payload, String key) throws ValidationException {
    if (!payload.has(key) || payload.isNull(key)) {
      return null;
    }
    Object raw = payload.opt(key);
    if (raw instanceof Boolean) {
      return (Boolean) raw;
    }
    if (raw instanceof String) {
      String value = ((String) raw).trim().toLowerCase(Locale.ROOT);
      if ("true".equals(value)) {
        return Boolean.TRUE;
      }
      if ("false".equals(value)) {
        return Boolean.FALSE;
      }
    }
    throw new ValidationException("Field '" + key + "' must be a boolean.");
  }

  private static String optString(JSONObject payload, String key, String fallback) {
    if (payload == null || !payload.has(key) || payload.isNull(key)) {
      return fallback;
    }
    Object value = payload.opt(key);
    if (value instanceof String) {
      return (String) value;
    }
    if (value instanceof Number || value instanceof Boolean) {
      return String.valueOf(value);
    }
    return fallback;
  }

  private static long requirePositiveUid(JSONObject payload) throws ValidationException {
    Long uid = optIntegralLong(payload.opt("uid"));
    if (uid == null || uid.longValue() <= 0L) {
      throw new ValidationException("Valid message UID is required.");
    }
    return uid.longValue();
  }

  private static Long optIntegralLong(Object raw) {
    if (raw == null || raw == JSONObject.NULL) {
      return null;
    }
    double value;
    if (raw instanceof Number) {
      value = ((Number) raw).doubleValue();
    } else if (raw instanceof String) {
      String text = ((String) raw).trim();
      if (text.isEmpty()) {
        return null;
      }
      try {
        value = Double.parseDouble(text);
      } catch (NumberFormatException e) {
        return null;
      }
    } else {
      return null;
    }
    if (Double.isNaN(value)
        || Double.isInfinite(value)
        || value != Math.rint(value)
        || value < Long.MIN_VALUE
        || value > Long.MAX_VALUE) {
      return null;
    }
    return Long.valueOf((long) value);
  }

  private static int parseSyncLimit(JSONObject payload) {
    if (!payload.has("limit") || payload.isNull("limit")) {
      return 15;
    }
    Object raw = payload.opt("limit");
    double value;
    if (raw instanceof Number) {
      value = ((Number) raw).doubleValue();
    } else if (raw instanceof String) {
      String text = ((String) raw).trim();
      if (text.isEmpty()) {
        return 15;
      }
      try {
        value = Double.parseDouble(text);
      } catch (NumberFormatException e) {
        return 15;
      }
    } else {
      return 15;
    }
    if (Double.isNaN(value) || value == 0d) {
      return 15;
    }
    if (value < 1d) {
      value = 1d;
    }
    if (value > 25d) {
      value = 25d;
    }
    return (int) Math.ceil(value);
  }

  private static JSONObject parsePayload(String payloadJson) throws ValidationException {
    if (payloadJson == null || payloadJson.trim().isEmpty()) {
      throw new ValidationException("Payload JSON is required.");
    }
    try {
      return new JSONObject(payloadJson);
    } catch (JSONException e) {
      throw new ValidationException("Invalid payload JSON.");
    }
  }

  private static ProxyConfig parseProxy(String raw) throws ValidationException {
    if (raw == null) {
      return null;
    }
    String value = raw.trim();
    if (value.isEmpty()) {
      return null;
    }
    if (value.length() > 512) {
      throw new ValidationException("Invalid proxy URL.");
    }
    URI uri;
    try {
      uri = new URI(value);
    } catch (URISyntaxException e) {
      throw new ValidationException("Invalid proxy URL.");
    }
    String scheme = uri.getScheme();
    if (scheme == null) {
      throw new ValidationException("Invalid proxy URL.");
    }
    scheme = scheme.toLowerCase(Locale.ROOT);
    boolean httpProxy = "http".equals(scheme) || "https".equals(scheme);
    boolean socksProxy =
        "socks".equals(scheme)
            || "socks4".equals(scheme)
            || "socks4a".equals(scheme)
            || "socks5".equals(scheme)
            || "socks5h".equals(scheme);
    if (!httpProxy && !socksProxy) {
      throw new ValidationException("Unsupported proxy URL scheme.");
    }
    String host = uri.getHost();
    int port = uri.getPort();
    if (host == null || host.isEmpty() || port < 1 || port > 65535) {
      throw new ValidationException("Invalid proxy URL.");
    }
    String path = uri.getPath();
    if (path != null && !path.isEmpty() && !"/".equals(path)) {
      throw new ValidationException("Invalid proxy URL.");
    }
    if (uri.getQuery() != null || uri.getFragment() != null) {
      throw new ValidationException("Invalid proxy URL.");
    }
    if (host.startsWith("[") && host.endsWith("]") && host.length() > 2) {
      host = host.substring(1, host.length() - 1);
    }
    String rawUserInfo = uri.getRawUserInfo();
    if (socksProxy) {
      if (rawUserInfo != null) {
        throw new ValidationException("SOCKS proxy authentication is not supported.");
      }
      return new ProxyConfig(false, host, port, null, null);
    }
    String user = null;
    String password = null;
    if (rawUserInfo != null) {
      if (rawUserInfo.isEmpty()) {
        throw new ValidationException("Invalid proxy URL.");
      }
      int colon = rawUserInfo.indexOf(':');
      if (colon >= 0) {
        user = decodeProxyCredential(rawUserInfo.substring(0, colon));
        password = decodeProxyCredential(rawUserInfo.substring(colon + 1));
      } else {
        user = decodeProxyCredential(rawUserInfo);
        password = "";
      }
      if (user.isEmpty()) {
        throw new ValidationException("Invalid proxy URL.");
      }
    }
    return new ProxyConfig(true, host, port, user, password);
  }

  private static String decodeProxyCredential(String raw) throws ValidationException {
    if (raw == null || raw.isEmpty()) {
      return "";
    }
    StringBuilder result = new StringBuilder(raw.length());
    byte[] pending = new byte[raw.length()];
    int pendingCount = 0;
    for (int i = 0; i < raw.length(); i++) {
      char ch = raw.charAt(i);
      if (ch == '%') {
        if (i + 2 >= raw.length()) {
          throw new ValidationException("Invalid proxy URL.");
        }
        int high = Character.digit(raw.charAt(i + 1), 16);
        int low = Character.digit(raw.charAt(i + 2), 16);
        if (high < 0 || low < 0) {
          throw new ValidationException("Invalid proxy URL.");
        }
        pending[pendingCount++] = (byte) ((high << 4) | low);
        i += 2;
      } else {
        if (pendingCount > 0) {
          result.append(new String(pending, 0, pendingCount, StandardCharsets.UTF_8));
          pendingCount = 0;
        }
        result.append(ch);
      }
    }
    if (pendingCount > 0) {
      result.append(new String(pending, 0, pendingCount, StandardCharsets.UTF_8));
    }
    return result.toString();
  }

  private static void applyProxyProperties(Properties props, String prefix, ProxyConfig proxy) {
    if (proxy == null) {
      return;
    }
    if (proxy.http) {
      props.setProperty(prefix + ".proxy.host", proxy.host);
      props.setProperty(prefix + ".proxy.port", String.valueOf(proxy.port));
      if (proxy.user != null) {
        props.setProperty(prefix + ".proxy.user", proxy.user);
        props.setProperty(
            prefix + ".proxy.password", proxy.password == null ? "" : proxy.password);
      }
    } else {
      props.setProperty(prefix + ".socks.host", proxy.host);
      props.setProperty(prefix + ".socks.port", String.valueOf(proxy.port));
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Credential redaction and error formatting
  // ---------------------------------------------------------------------------------------------

  private static String sanitizeException(Throwable throwable, Secrets secrets) {
    return sanitizeText(describeThrowable(throwable), secrets);
  }

  private static String describeThrowable(Throwable throwable) {
    if (throwable == null) {
      return "Mail request failed.";
    }
    String message = throwable.getMessage();
    if (message == null || message.trim().isEmpty()) {
      message = throwable.getClass().getSimpleName();
    }
    Throwable cause = throwable.getCause();
    int depth = 0;
    while (cause != null && cause != throwable && depth < 4) {
      String causeMessage = cause.getMessage();
      if (causeMessage != null
          && !causeMessage.trim().isEmpty()
          && !message.contains(causeMessage)) {
        message = message + ": " + causeMessage;
      }
      cause = cause.getCause();
      depth++;
    }
    return message;
  }

  private static String sanitizeText(String text, Secrets secrets) {
    String message = text == null ? "" : text;
    if (secrets != null) {
      message = secrets.redact(message);
    }
    message = message.replace('\r', ' ').replace('\n', ' ').trim();
    if (message.isEmpty()) {
      message = "Mail request failed.";
    }
    if (message.length() > 600) {
      message = message.substring(0, 600) + "...";
    }
    return message;
  }

  private static final class Secrets {
    private final List<String> values = new ArrayList<String>();

    void add(String value) {
      if (value == null || value.isEmpty()) {
        return;
      }
      if (!values.contains(value)) {
        values.add(value);
      }
    }

    void addCredentials(String username, String password, String proxy) {
      add(password);
      if (username != null && !username.isEmpty()) {
        add(username);
        String trimmed = username.trim();
        if (!trimmed.isEmpty()) {
          add(trimmed);
        }
      }
      addProxy(proxy);
    }

    void addProxy(String rawProxy) {
      if (rawProxy == null) {
        return;
      }
      String proxy = rawProxy.trim();
      if (proxy.isEmpty()) {
        return;
      }
      add(proxy);
      int schemeIndex = proxy.indexOf("://");
      int start = schemeIndex >= 0 ? schemeIndex + 3 : 0;
      int at = proxy.indexOf('@', start);
      if (at > start) {
        String userInfo = proxy.substring(start, at);
        add(userInfo);
        int colon = userInfo.indexOf(':');
        if (colon >= 0 && colon + 1 < userInfo.length()) {
          add(userInfo.substring(colon + 1));
        }
      }
    }

    String redact(String message) {
      if (message == null || message.isEmpty() || values.isEmpty()) {
        return message;
      }
      List<String> ordered = new ArrayList<String>(values);
      Collections.sort(
          ordered,
          new Comparator<String>() {
            @Override
            public int compare(String left, String right) {
              return right.length() - left.length();
            }
          });
      String result = message;
      for (String value : ordered) {
        result = result.replace(value, "***");
      }
      return result;
    }

    static void collect(JSONObject payload, Secrets secrets) {
      collectNode(payload, secrets, 0);
    }

    private static void collectNode(Object node, Secrets secrets, int depth) {
      if (node == null || depth > 5 || !(node instanceof JSONObject)) {
        return;
      }
      JSONObject object = (JSONObject) node;
      Iterator<String> keys = object.keys();
      while (keys.hasNext()) {
        String key = keys.next();
        Object value = object.opt(key);
        if (value == null || value == JSONObject.NULL) {
          continue;
        }
        String lower = key.toLowerCase(Locale.ROOT);
        if ("password".equals(lower) || "pass".equals(lower)) {
          if (value instanceof String) {
            secrets.add((String) value);
          } else if (value instanceof Number || value instanceof Boolean) {
            secrets.add(String.valueOf(value));
          }
        } else if ("username".equals(lower) || "user".equals(lower)) {
          if (value instanceof String) {
            String username = (String) value;
            if (username.length() >= 2) {
              secrets.add(username);
            }
            String trimmed = username.trim();
            if (trimmed.length() >= 2) {
              secrets.add(trimmed);
            }
          }
        } else if ("proxy".equals(lower)) {
          if (value instanceof String) {
            secrets.addProxy((String) value);
          }
        } else if (value instanceof JSONObject) {
          collectNode(value, secrets, depth + 1);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Bridge / JSON helpers and small data holders
  // ---------------------------------------------------------------------------------------------

  private static void resolve(
      WebView webView, String requestId, int status, JSONObject body) {
    if (webView == null) {
      return;
    }
    String envelopeJson;
    try {
      JSONObject envelope = new JSONObject();
      put(envelope, "status", status);
      put(envelope, "body", body);
      envelopeJson = envelope.toString();
    } catch (RuntimeException e) {
      envelopeJson =
          "{\"status\":502,\"body\":{\"ok\":false,\"error\":\"Failed to serialize response.\"}}";
    }
    final String js =
        "window.__omniNativeMailResolve("
            + JSONObject.quote(requestId == null ? "" : requestId)
            + ","
            + JSONObject.quote(envelopeJson)
            + ")";
    postJavascript(webView, js);
  }

  private static void emitEvent(
      WebView webView, String requestId, String eventName, JSONObject data) {
    if (webView == null) {
      return;
    }
    String dataJson;
    try {
      dataJson = data == null ? "{}" : data.toString();
    } catch (RuntimeException e) {
      dataJson = "{}";
    }
    final String js =
        "window.__omniNativeMailEvent("
            + JSONObject.quote(requestId == null ? "" : requestId)
            + ","
            + JSONObject.quote(eventName)
            + ","
            + JSONObject.quote(dataJson)
            + ")";
    postJavascript(webView, js);
  }

  private static void postJavascript(final WebView webView, final String javascript) {
    try {
      webView.post(
          new Runnable() {
            @Override
            public void run() {
              try {
                webView.evaluateJavascript(javascript, null);
              } catch (RuntimeException ignored) {
                // The WebView was destroyed between post() and execution.
              }
            }
          });
    } catch (RuntimeException ignored) {
      // The WebView is detached; there is no receiver left to notify.
    }
  }

  private static JSONObject errorBody(String message) {
    JSONObject body = new JSONObject();
    put(body, "ok", false);
    put(body, "error", message == null ? "Mail request failed." : message);
    return body;
  }

  private static JSONObject errorData(String message) {
    JSONObject data = new JSONObject();
    put(data, "message", message == null ? "Mail request failed." : message);
    return data;
  }

  private static void put(JSONObject object, String key, Object value) {
    try {
      object.put(key, value == null ? JSONObject.NULL : value);
    } catch (JSONException e) {
      throw new IllegalStateException("JSON encoding failed.", e);
    }
  }

  private static void put(JSONArray array, Object value) {
    array.put(value == null ? JSONObject.NULL : value);
  }

  private static void closeStoreQuietly(Store store) {
    if (store == null) {
      return;
    }
    try {
      if (store.isConnected()) {
        store.close();
      }
    } catch (Exception ignored) {
      // Best-effort cleanup; the request outcome has already been determined.
    }
  }

  private static void closeFolderQuietly(Folder folder) {
    if (folder == null) {
      return;
    }
    try {
      if (folder.isOpen()) {
        folder.close(false);
      }
    } catch (Exception ignored) {
      // Best-effort cleanup; the request outcome has already been determined.
    }
  }

  private static void closeTransportQuietly(Transport transport) {
    if (transport == null) {
      return;
    }
    try {
      if (transport.isConnected()) {
        transport.close();
      }
    } catch (Exception ignored) {
      // Best-effort cleanup; the SMTP delivery result is already known.
    }
  }

  private static ThreadFactory daemonThreadFactory(final String name) {
    return new ThreadFactory() {
      @Override
      public Thread newThread(Runnable runnable) {
        Thread thread = new Thread(runnable, name);
        thread.setDaemon(true);
        return thread;
      }
    };
  }

  private static final class ValidationException extends Exception {
    ValidationException(String message) {
      super(message);
    }
  }

  private static final class ImapConfig {
    String host;
    int port;
    boolean tls;
    String username;
    String password;
    String proxy;
    String folder;
  }

  private static final class IdleConfig {
    String host;
    int port;
    boolean tls;
    String username;
    String password;
    String mailbox;
    String proxy;
  }

  private static final class SmtpConfig {
    String host;
    int port;
    boolean secure;
    String username;
    String password;
    String proxy;
  }

  private static final class ProxyConfig {
    final boolean http;
    final String host;
    final int port;
    final String user;
    final String password;

    ProxyConfig(boolean http, String host, int port, String user, String password) {
      this.http = http;
      this.host = host;
      this.port = port;
      this.user = user;
      this.password = password;
    }
  }

  private static final class FolderEntry {
    final String path;
    final String name;
    final String specialUse;
    final String delimiter;

    FolderEntry(String path, String name, String specialUse, String delimiter) {
      this.path = path;
      this.name = name;
      this.specialUse = specialUse;
      this.delimiter = delimiter;
    }
  }

  private static final class SyncCandidate {
    final long uid;
    final Message message;

    SyncCandidate(long uid, Message message) {
      this.uid = uid;
      this.message = message;
    }
  }

  private static final class SyncBatchResult {
    int syncedBytes;
    boolean truncated;
    final List<Long> skippedUids = new ArrayList<Long>();
    final JSONArray messages = new JSONArray();
  }

  private static final class AttachmentData {
    final byte[] content;
    final String filename;
    final String contentType;
    final String cid;

    AttachmentData(byte[] content, String filename, String contentType, String cid) {
      this.content = content;
      this.filename = filename;
      this.contentType = contentType;
      this.cid = cid;
    }
  }

  private static final class CappedByteArrayOutputStream extends OutputStream {
    private final int limit;
    private final ByteArrayOutputStream buffer;
    private long total;
    private boolean overflow;

    CappedByteArrayOutputStream(int limit) {
      this.limit = Math.max(0, limit);
      this.buffer = new ByteArrayOutputStream(Math.min(this.limit, 64 * 1024));
    }

    @Override
    public void write(int value) {
      if (total < (long) limit) {
        buffer.write(value);
      } else {
        overflow = true;
      }
      total++;
    }

    @Override
    public void write(byte[] bytes, int offset, int length) {
      if (length <= 0) {
        return;
      }
      long remaining = (long) limit - total;
      if (remaining > 0L) {
        int take = (int) Math.min(remaining, (long) length);
        buffer.write(bytes, offset, take);
        if (take < length) {
          overflow = true;
        }
      } else {
        overflow = true;
      }
      total += length;
    }

    boolean overflow() {
      return overflow || total > (long) limit;
    }

    long sizeLong() {
      return total;
    }

    byte[] toByteArray() {
      return buffer.toByteArray();
    }
  }
}
