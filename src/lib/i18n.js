import { useStore } from '../world/store';

/** Returns the translator for the current language and re-renders on a switch.
 *  Copy lives next to its use as an English and German pair. */
export function useT() {
  const lang = useStore((s) => s.lang);
  return (en, de) => (lang === 'de' ? de : en);
}

export function useLang() {
  return useStore((s) => s.lang);
}

/** Non-reactive translator for code that runs outside a component. */
export function tNow(en, de) {
  return useStore.getState().lang === 'de' ? de : en;
}
