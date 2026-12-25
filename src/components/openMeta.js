// Open a title from any list. TMDB items ("tmdb:<type>:<id>") are turned into their IMDb id first, so the
// title page and the sources work exactly as for any other title.
import { Alert } from 'react-native';
import { metaHref } from './media';
import { isTmdbMeta, imdbOf } from '../tmdb';
import { t } from '../i18n';

let opening = false;
export async function openMeta(router, meta) {
  if (!isTmdbMeta(meta)) { router.push(metaHref(meta)); return; }
  if (opening) return;
  opening = true;
  try {
    const imdb = await imdbOf(meta.type, meta.tmdbId);
    if (imdb) router.push(metaHref({ ...meta, id: imdb }));
    else Alert.alert(meta.name, t('noImdb'));
  } catch { Alert.alert(meta.name, t('noImdb')); }
  finally { opening = false; }
}
