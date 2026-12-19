import { backLabel, backTarget, goTo } from '../lib/router';
import { Icon } from './kit';

/** Back to the page you came from; the fallback when you opened this page directly. */
export function BackBtn({ fallback }: { fallback: string }) {
  const to = backTarget(fallback);
  return <button className="ghost" onClick={() => goTo(to)}><Icon n="left" />{backLabel(to)}</button>;
}
