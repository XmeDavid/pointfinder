import i18n, { type BackendModule } from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import en from '@pointfinder/i18n/locales/en.json';

const languageByHost: Record<string, string> = {
  "pointfinder.pt": "pt",
  "pointfinder.ch": "de",
};

const hostLanguageDetector = {
  name: "hostname",
  lookup() {
    if (typeof window === "undefined") {
      return undefined;
    }
    const host = window.location.hostname.toLowerCase();
    return languageByHost[host];
  },
  cacheUserLanguage() {
    // Persisted user preference remains managed by localStorage cache.
  },
};

const languageDetector = new LanguageDetector();
languageDetector.addDetector(hostLanguageDetector);

const catalogs = {
  pt: () => import('@pointfinder/i18n/locales/pt.json'),
  de: () => import('@pointfinder/i18n/locales/de.json'),
};

let pendingCatalogs = 0;
export const isLoadingCatalog = () => pendingCatalogs > 0;

const catalogBackend: BackendModule = {
  type: 'backend',
  init() {},
  read(language, _namespace, done) {
    if (language !== 'pt' && language !== 'de') return done(new Error(`Unsupported language: ${language}`), false);
    pendingCatalogs++;
    void catalogs[language]().finally(() => { pendingCatalogs--; })
      .then(({ default: catalog }) => done(null, catalog), (error) => done(error, false));
  },
};

export const languageReady = i18n
  .use(catalogBackend)
  .use(languageDetector)
  .use(initReactI18next)
  .init({
    resources: { en: { translation: en } },
    partialBundledLanguages: true,
    fallbackLng: 'en',
    supportedLngs: ["en", "pt", "de"],
    interpolation: {
      escapeValue: false,
    },
    detection: {
      order: ["localStorage", "hostname", "navigator"],
      caches: ["localStorage"],
      lookupLocalStorage: "pointfinder-lang",
    },
    initImmediate: false,
  });

export default i18n;
