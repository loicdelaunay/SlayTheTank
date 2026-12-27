import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { loadManifest } from './art/manifest.ts';
import './styles/base.css';
import './styles/card.css';
import './styles/combat.css';
import './styles/rooms.css';
import './styles/pages.css';
import './styles/progress.css';
import './styles/boite.css';
import './styles/map.css';
import './styles/feel.css';
import './styles/duel.css';

const root = createRoot(document.getElementById('root')!);

async function start(): Promise<void> {
  // Les images finales remplacent les provisoires : on leur laisse une chance d'arriver avant le premier dessin.
  await Promise.race([loadManifest(), new Promise((r) => setTimeout(r, 1200))]);
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('demo')) {
    const { Demo } = await import('./demo/Demo.tsx');
    root.render(<Demo />);
    return;
  }
  root.render(<App />);
}
void start();
