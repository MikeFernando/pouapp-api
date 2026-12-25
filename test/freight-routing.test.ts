import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  decodePolyline,
  elevationStats,
  freightLocalStreetName,
  freightSearchQuery,
  isFreightHomeAddress,
  maneuverFromValhalla,
} from '../src/services/freight-routing.ts';

describe('freight routing helpers', () => {
  it('normalizes saved freight destinations', () => {
    assert.equal(
      freightSearchQuery('Casa'),
      'Rua Ernesto dos Santos Lisboa, 45, Alto da Tenda, Apiaí, SP, 18321-188',
    );
    assert.equal(
      freightSearchQuery(
        'João Cândido Oliveira, 10, Pinheiros, Apiaí, São Paulo',
      ),
      'Rua João Cândido de Oliveira, 10, Apiaí, SP',
    );
    assert.equal(freightSearchQuery('Ceasa'), 'Ceasa Curitiba, PR');
    assert.equal(freightSearchQuery('970 Rua José'), 'Rua José, 970, Apiaí, SP');
    assert.equal(isFreightHomeAddress('Casa'), true);
    assert.equal(
      isFreightHomeAddress(
        'Rua Ernesto dos Santos Lisboa, 45, Alto da Tenda, Apiaí, 18321-188',
      ),
      true,
    );
    assert.equal(
      freightLocalStreetName('Rua Manoel Pacheco de Carvalho', {
        latitude: -24.5145844,
        longitude: -48.8545245,
      }),
      'Rua Ernesto dos Santos Lisboa',
    );
  });

  it('decodes a Valhalla polyline into road coordinates', () => {
    const points = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);
    assert.equal(points.length, 3);
    assert.ok(Math.abs(points[0]!.latitude - 38.5) < 0.001);
    assert.ok(Math.abs(points[0]!.longitude + 120.2) < 0.001);
  });

  it('adds climb and descent time on mountain roads', () => {
    const flat = elevationStats([800, 800, 801, 800], 30);
    const mountain = elevationStats([800, 820, 845, 830, 800], 30);

    assert.equal(flat.gainMeters, 1);
    assert.ok(mountain.gainMeters > 40);
    assert.ok(mountain.lossMeters > 40);
    assert.ok(mountain.extraSeconds > flat.extraSeconds);
  });

  it('maps Valhalla turns to left and right maneuvers', () => {
    assert.equal(maneuverFromValhalla(15), 'left');
    assert.equal(maneuverFromValhalla(10), 'right');
    assert.equal(maneuverFromValhalla(8), 'straight');
  });
});
