import { useEffect, useMemo, useState } from 'react';
import { Photo, PhotoTargetType } from '../types';

/**
 * The photos of many items at once, with thumbnail URLs, keyed by item id. Loads the photo
 * service only when needed, so screens in the main bundle can use it.
 */
export const useItemPhotos = (targetType: PhotoTargetType, ids: string[], enabled: boolean, version = 0) => {
  const key = useMemo(() => [...ids].sort().join(','), [ids]);
  const [state, setState] = useState<{ photos: Record<string, Photo[]>; urls: Record<string, string> }>({ photos: {}, urls: {} });
  useEffect(() => {
    if (!enabled || !key) return;
    let live = true;
    (async () => {
      const { photoService } = await import('./photoService');
      const list = await photoService.list(targetType, key.split(','));
      const urls = await photoService.urls(list, true);
      if (!live) return;
      const photos: Record<string, Photo[]> = {};
      list.forEach(p => { (photos[p.target_id] ||= []).push(p); });
      setState({ photos, urls });
    })();
    return () => { live = false; };
  }, [targetType, key, enabled, version]);
  return state;
};
