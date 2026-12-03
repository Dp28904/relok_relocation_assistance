import React from 'react';
import { localityGroups } from '@/lib/cities';

/**
 * The `<option>`s of an area dropdown for a city. Gandhinagar's 30 sectors and its suburbs sit under
 * their own headings so a long list stays easy to scan; a city without headings is one plain list.
 */
export function LocalityOptions({ city }: { city: string }) {
  return (
    <>
      {localityGroups(city).map((g) => {
        const options = g.names.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ));
        return g.label ? (
          <optgroup key={g.label} label={g.label}>
            {options}
          </optgroup>
        ) : (
          <React.Fragment key="plain">{options}</React.Fragment>
        );
      })}
    </>
  );
}
