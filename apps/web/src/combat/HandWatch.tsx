import { Component, type ReactNode } from 'react';
import { flyCard, hasFlown, snapCard, type Fate, type Snap } from './cardFx.ts';

interface Props { uids: readonly string[]; fateOf: (uid: string) => Fate; children: ReactNode }
/** Photographie les cartes juste avant qu'elles quittent la main, puis les envoie vers leur pile. Seule une classe peut lire la page à ce moment-là. */
export class HandWatch extends Component<Props> {
  override getSnapshotBeforeUpdate(prev: Props): [string, Snap][] | null {
    if (prev.uids === this.props.uids) return null;
    const stay = new Set(this.props.uids);
    return prev.uids.flatMap((uid) => { const snap = stay.has(uid) || hasFlown(uid) ? null : snapCard(uid); return snap ? [[uid, snap] as [string, Snap]] : []; });
  }
  override componentDidUpdate(_p: Props, _s: unknown, gone: [string, Snap][] | null): void {
    gone?.forEach(([uid, snap], i) => void flyCard(snap, this.props.fateOf(uid), null, i * 38));
  }
  override render(): ReactNode { return this.props.children; }
}
