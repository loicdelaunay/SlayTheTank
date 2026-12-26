import { create } from 'zustand';

export interface Toast { id: number; text: string; tone: 'info' | 'bad' | 'good' }
interface Toasts { list: Toast[]; push: (text: string, tone?: Toast['tone']) => void; drop: (id: number) => void }
let next = 1;
export const useToasts = create<Toasts>((set) => ({
  list: [],
  push: (text, tone = 'info') => {
    const id = next++;
    set((s) => ({ list: [...s.list.filter((t) => t.text !== text), { id, text, tone }].slice(-3) }));
    setTimeout(() => set((s) => ({ list: s.list.filter((t) => t.id !== id) })), 4200);
  },
  drop: (id) => set((s) => ({ list: s.list.filter((t) => t.id !== id) })),
}));
export const toast = (text: string, tone?: Toast['tone']): void => useToasts.getState().push(text, tone);
