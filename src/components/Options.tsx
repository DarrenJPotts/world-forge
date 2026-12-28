import { Fragment } from 'react';
import type { Group } from '../../shared/groups';

/** The choices of a dropdown under headings. With only one heading there is nothing to tell apart, so it is left out. */
export function Options<T>({ groups, of }: { groups: Group<T>[]; of: (t: T) => { value: string | number; name: string; title?: string; disabled?: boolean } }) {
  const option = (t: T) => {
    const o = of(t);
    return <option key={o.value} value={o.value} title={o.title} disabled={o.disabled}>{o.name}</option>;
  };
  return groups.map(([name, list]) => (name && groups.length > 1 ? <optgroup key={name} label={name}>{list.map(option)}</optgroup> : <Fragment key={name || (list.length ? of(list[0]).value : '')}>{list.map(option)}</Fragment>));
}
