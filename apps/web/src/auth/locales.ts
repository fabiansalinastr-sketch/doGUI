import { type LocalSummary, type MeResponse } from '@dogui/shared';

/**
 * Locales de la cuenta del dueño. Una sesión guardada por una versión anterior de la app no trae
 * la lista: se trata como un solo local.
 */
export function localesOf(me: Pick<MeResponse, 'locales'> | null | undefined): LocalSummary[] {
  return me?.locales ?? [];
}
