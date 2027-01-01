package app.omnimail.sovereign;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.security.Key;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Hardware-backed device secret storage for the OmniMail vault (ADR-2).
 *
 * <p>A random 32-byte device secret is encrypted with an AES-256-GCM key held
 * in the Android Keystore (alias {@code omnimail_vault_device_key}) and the
 * resulting {@code base64(iv):base64(ciphertext)} value is persisted in
 * private SharedPreferences ({@code omnimail_keystore}, key
 * {@code vault_secret_v1}). The Keystore key never leaves the device and does
 * not require user authentication, so it is usable from background services.
 *
 * <p>If a stored secret exists but cannot be decrypted (key invalidated or
 * ciphertext corrupted), the helper fails closed by returning an empty string
 * and never replaces the stored secret, preventing silent vault data loss.
 * Factory reset should call {@link #reset(Context)} to remove both the stored
 * ciphertext and the Keystore key.
 */
public final class OmniMailKeystore {
  private static final String KEYSTORE_PROVIDER = "AndroidKeyStore";
  private static final String KEY_ALIAS = "omnimail_vault_device_key";
  private static final String PREFS_NAME = "omnimail_keystore";
  private static final String PREF_KEY_SECRET = "vault_secret_v1";
  private static final String TRANSFORMATION = "AES/GCM/NoPadding";
  private static final String IV_SEPARATOR = ":";
  private static final int SECRET_BYTES = 32;
  private static final int IV_BYTES = 12;
  private static final int GCM_TAG_BITS = 128;
  private static final int GCM_TAG_BYTES = GCM_TAG_BITS / 8;

  private OmniMailKeystore() {}

  /**
   * Returns base64-encoded 32-byte device secret, creating it on first call. Empty string on failure.
   */
  public static synchronized String getOrCreateSecret(Context context) {
    if (context == null) {
      return "";
    }
    Context appContext = resolveContext(context);
    SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    if (prefs == null) {
      return "";
    }
    try {
      String stored = prefs.getString(PREF_KEY_SECRET, null);
      if (stored != null) {
        return decryptStoredSecret(stored);
      }
      return createAndStoreSecret(prefs);
    } catch (Exception ignored) {
      return "";
    }
  }

  /** Removes the stored encrypted secret and deletes the Android Keystore key (used by factory reset). */
  public static synchronized void reset(Context context) {
    if (context == null) {
      return;
    }
    Context appContext = resolveContext(context);
    try {
      SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
      if (prefs != null) {
        prefs.edit().remove(PREF_KEY_SECRET).commit();
      }
    } catch (Exception ignored) {
      // Best-effort cleanup: still attempt to delete the Keystore key below.
    }
    try {
      KeyStore keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER);
      keyStore.load(null);
      if (keyStore.containsAlias(KEY_ALIAS)) {
        keyStore.deleteEntry(KEY_ALIAS);
      }
    } catch (Exception ignored) {
      // Best-effort cleanup: factory reset must not fail if Keystore is unavailable.
    }
  }

  private static Context resolveContext(Context context) {
    Context application = context.getApplicationContext();
    return application != null ? application : context;
  }

  private static String createAndStoreSecret(SharedPreferences prefs) throws Exception {
    SecretKey key = getOrCreateKey();
    byte[] secret = new byte[SECRET_BYTES];
    SecureRandom random = new SecureRandom();
    random.nextBytes(secret);

    String encodedSecret;
    try {
      Cipher cipher = Cipher.getInstance(TRANSFORMATION);
      // AndroidKeyStore generates the IV for randomized AES/GCM keys; passing a
      // caller IV would be rejected because setRandomizedEncryptionRequired(true).
      cipher.init(Cipher.ENCRYPT_MODE, key);
      byte[] iv = cipher.getIV();
      if (iv == null || iv.length != IV_BYTES) {
        return "";
      }
      byte[] ciphertext = cipher.doFinal(secret);
      String stored = Base64.encodeToString(iv, Base64.NO_WRAP)
          + IV_SEPARATOR
          + Base64.encodeToString(ciphertext, Base64.NO_WRAP);
      encodedSecret = Base64.encodeToString(secret, Base64.NO_WRAP);
      if (!prefs.edit().putString(PREF_KEY_SECRET, stored).commit()) {
        return "";
      }
    } finally {
      Arrays.fill(secret, (byte) 0);
    }
    return encodedSecret;
  }

  private static String decryptStoredSecret(String stored) {
    try {
      int separator = stored.indexOf(IV_SEPARATOR);
      if (separator <= 0 || separator != stored.lastIndexOf(IV_SEPARATOR)) {
        return "";
      }
      String ivPart = stored.substring(0, separator);
      String ciphertextPart = stored.substring(separator + 1);
      if (ivPart.isEmpty() || ciphertextPart.isEmpty()) {
        return "";
      }
      byte[] iv = Base64.decode(ivPart, Base64.NO_WRAP);
      byte[] ciphertext = Base64.decode(ciphertextPart, Base64.NO_WRAP);
      if (iv.length != IV_BYTES || ciphertext.length < GCM_TAG_BYTES) {
        return "";
      }
      SecretKey key = loadExistingKey();
      if (key == null) {
        return "";
      }
      Cipher cipher = Cipher.getInstance(TRANSFORMATION);
      cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(GCM_TAG_BITS, iv));
      byte[] plaintext = cipher.doFinal(ciphertext);
      try {
        if (plaintext.length != SECRET_BYTES) {
          return "";
        }
        return Base64.encodeToString(plaintext, Base64.NO_WRAP);
      } finally {
        Arrays.fill(plaintext, (byte) 0);
      }
    } catch (Exception ignored) {
      return "";
    }
  }

  private static SecretKey loadExistingKey() throws Exception {
    KeyStore keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER);
    keyStore.load(null);
    if (!keyStore.containsAlias(KEY_ALIAS)) {
      return null;
    }
    Key key = keyStore.getKey(KEY_ALIAS, null);
    return key instanceof SecretKey ? (SecretKey) key : null;
  }

  private static SecretKey getOrCreateKey() throws Exception {
    KeyStore keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER);
    keyStore.load(null);
    if (keyStore.containsAlias(KEY_ALIAS)) {
      Key existing = null;
      try {
        existing = keyStore.getKey(KEY_ALIAS, null);
      } catch (Exception ignored) {
        // Key is unusable; no secret is stored yet, so the alias may be recreated below.
      }
      if (existing instanceof SecretKey) {
        return (SecretKey) existing;
      }
      keyStore.deleteEntry(KEY_ALIAS);
    }

    KeyGenerator generator = KeyGenerator.getInstance(
        KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER);
    KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
        KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
        .setKeySize(SECRET_BYTES * 8)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setRandomizedEncryptionRequired(true)
        .setUserAuthenticationRequired(false)
        .build();
    generator.init(spec);
    return generator.generateKey();
  }
}
