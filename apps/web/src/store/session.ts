import { create } from 'zustand';
import { api, type Me } from '../net/api.ts';
import { useSettings } from './settings.ts';

interface Session {
  me: Me | null;
  /** loading : on ne sait pas encore ; offline : le serveur ne répond pas. */
  status: 'loading' | 'ready' | 'offline';
  refresh: () => Promise<void>;
  setMe: (me: Me | null) => void;
}

export const useSession = create<Session>((set) => ({
  me: null,
  status: 'loading',
  refresh: async () => {
    try {
      const { me } = await api.me();
      set({ me, status: 'ready' });
      if (me) useSettings.getState().set({ lang: me.lang });
    } catch { set({ status: 'offline' }); }
  },
  setMe: (me) => {
    set({ me, status: 'ready' });
    if (me) useSettings.getState().set({ lang: me.lang });
  },
}));
