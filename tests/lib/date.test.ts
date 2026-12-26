import { expect, test } from 'vitest';
import { placeAndDate } from '../../src/lib/date';

test.each([
    [{ location: 'Berlin', date: '2018-08-03' }, 'Berlin, August 3, 2018'],
    [{ date: '2018-08-03' }, 'August 3, 2018'],
    [{ location: 'Berlin' }, 'Berlin'],
    [{}, ''],
])('placeAndDate of %j is "%s"', (photo, want) => expect(placeAndDate(photo)).toBe(want));
