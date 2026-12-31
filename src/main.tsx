import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {I18nProvider} from './i18n/LocalizationProvider.tsx';
import {UpdateProgressToast} from './components/UpdateProgressToast.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <I18nProvider>
    <App />
    <UpdateProgressToast />
  </I18nProvider>
);
