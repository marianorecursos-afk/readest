import { useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import { updateIndex, type VaultIndex } from '@/services/obsidian/vaultIndex';
import type { AppService } from '@/types/system';
import { findVaultRoot } from '@/services/obsidian/vaultFiles';

// App my Reader: the vault index behind the [[note]] and #tag suggestions.
// Kept in memory and in the app's settings folder; brought up to date when a
// comment editor opens and when the app comes back to the foreground.

const CACHE_PATH = 'obsidian/vault-index.json';

let memory: { root: string; index: VaultIndex } | null = null;
let pending: Promise<VaultIndex> | null = null;
const listeners = new Set<(index: VaultIndex) => void>();

const loadCache = async (appService: AppService, root: string): Promise<VaultIndex> => {
  if (memory?.root === root) return memory.index;
  try {
    const raw = (await appService.readFile(CACHE_PATH, 'Settings', 'text')) as string;
    const cached = JSON.parse(raw) as { root: string; index: VaultIndex };
    if (cached.root === root) return cached.index;
  } catch {
    // No cache yet.
  }
  return { files: {} };
};

export const refreshVaultIndex = async (
  appService: AppService,
  folder: string,
): Promise<VaultIndex> => {
  if (pending) return pending;
  pending = (async () => {
    const root = await findVaultRoot(appService, folder);
    const previous = await loadCache(appService, root);
    const index = await updateIndex(previous, {
      list: () => appService.readDirectory(root, 'None', ['md']),
      read: async (path) =>
        (await appService.readFile(`${root}/${path}`, 'None', 'text')) as string,
    });
    memory = { root, index };
    try {
      await appService.createDir('obsidian', 'Settings');
      await appService.writeFile(CACHE_PATH, 'Settings', JSON.stringify(memory));
    } catch (error) {
      console.warn('Vault index: could not save the cache', error);
    }
    listeners.forEach((listener) => listener(index));
    return index;
  })().finally(() => {
    pending = null;
  });
  return pending;
};

/** The vault index, or null while the Obsidian integration is off. */
export const useVaultIndex = (): VaultIndex | null => {
  const { envConfig } = useEnv();
  const obsidian = useSettingsStore((s) => s.settings.obsidian);
  const [index, setIndex] = useState<VaultIndex | null>(memory?.index ?? null);

  useEffect(() => {
    if (!obsidian?.enabled || !obsidian.folder) return;
    const folder = obsidian.folder;
    listeners.add(setIndex);
    const refresh = async () => {
      try {
        await refreshVaultIndex(await envConfig.getAppService(), folder);
      } catch (error) {
        console.warn('Vault index: refresh failed', error);
      }
    };
    refresh();
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      listeners.delete(setIndex);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [envConfig, obsidian?.enabled, obsidian?.folder]);

  return obsidian?.enabled ? index : null;
};
