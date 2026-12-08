import { TileCache } from './TileCache';

/**
 * Small fixed panel showing cache size and a Clear button.
 * Mounts at bottom-left, semi-transparent dark background.
 */
export function mountCachePanel(cache: TileCache, parent = document.body): void {
  const panel = document.createElement('div');
  panel.id = 'cache-panel';
  panel.style.position = 'fixed';
  panel.style.bottom = '10px';
  panel.style.left = '10px';
  panel.style.backgroundColor = 'rgba(0, 0, 0, 0.6)';
  panel.style.color = 'white';
  panel.style.padding = '8px';
  panel.style.borderRadius = '4px';
  panel.style.fontSize = '11px';
  panel.style.zIndex = '1000';
  panel.style.maxWidth = '250px';

  const clearBtn = document.createElement('button');
  clearBtn.id = 'cache-clear';
  clearBtn.textContent = 'Clear';
  clearBtn.style.marginTop = '6px';
  clearBtn.style.padding = '4px 8px';
  clearBtn.style.fontSize = '10px';

  panel.appendChild(clearBtn);
  parent.appendChild(panel);

  async function refresh(): Promise<void> {
    const stats = await cache.stats();
    const bytes = stats.bytes;
    const mb = bytes / (1024 * 1024);
    const sizeText = mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(2)} MB`;
    const persistText = stats.persisted === true ? 'persistent' : 'may be cleared by browser';
    const coolingText = stats.cooling ? ' · network paused (3 misses)' : '';
    panel.textContent = `Map cache: ${stats.count} tiles · ${sizeText} · ${persistText}${coolingText}`;
  }

  clearBtn.addEventListener('click', async () => {
    await cache.clear();
    await refresh();
  });

  // Initial refresh and periodic updates
  refresh();
  const interval = setInterval(refresh, 5000);

  // Cleanup on unmount (though this panel stays for the session)
  parent.addEventListener('beforeunload', () => {
    clearInterval(interval);
  });
}
