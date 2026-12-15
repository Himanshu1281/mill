import { Combo } from './Combo';
/** Combo fed with [value, label] pairs. */
export const ComboLazy = ({ noun, label, value, opts, onChange }: { noun: string; label: string; value: string; opts: [string, string][]; onChange: (v: string) => void }) => (
  <Combo noun={noun} label={label} value={value} options={opts.map(([v, t]) => ({ v, t }))} onChange={onChange} />
);
