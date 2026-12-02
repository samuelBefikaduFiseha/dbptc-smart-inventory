/**
 * Localization scaffold. English is the default and only active language.
 * am.json is prepared for future Amharic support; strings are migrated to t() keys
 * module by module (see docs/IMPLEMENTATION_CHECKLIST.md).
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import am from './locales/am.json';

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, am: { translation: am } },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export default i18n;
