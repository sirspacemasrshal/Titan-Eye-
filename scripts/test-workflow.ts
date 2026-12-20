/// <reference types="node" />
import assert from 'node:assert/strict';
import { storeKey, visiblePlace } from '../src/maps/locationIdentity';
import { endpoints, moveStop, newStop, removeStop, updateStop } from '../src/maps/stops';
import {
  toggleService,
  parseServiceTypes,
  serviceTypesLiteral,
  serviceTypesText,
  precedes,
  type ServiceType,
} from '../src/ui/labels';

let order: ServiceType[] = [];
for (const t of ['dismantling', 'installation', 'transportation'] as const) order = toggleService(order, t);
assert.equal(serviceTypesText(order), 'Dismantle → Installation → Transport');
assert.deepEqual(parseServiceTypes(serviceTypesLiteral(order)), order);
assert.deepEqual(parseServiceTypes(JSON.stringify(order)), order);
assert.equal(precedes(order, 'transportation', 'installation'), false);
order = toggleService(order, 'dismantling');
assert.deepEqual(order, ['installation', 'transportation']);
assert.deepEqual(toggleService(order, 'dismantling'), ['installation', 'transportation', 'dismantling']);
assert.equal(storeKey('  New   Store '), storeKey('new store'));
assert(!visiblePlace({ type: 'company_office', name: 'Office' }));
assert(!visiblePlace({ type: 'other', name: 'Munirka Godown' }));
const route = endpoints([newStop('a'), newStop('b', 'both'), newStop('c', 'pickup')]);
assert.deepEqual(
  route.map((s) => s.stopType),
  ['pickup', 'both', 'drop'],
);
for (const list of [
  moveStop(route, 1, -1),
  moveStop(route, 1, 1),
  removeStop(route, 'a'),
  removeStop(route, 'c'),
  updateStop(route, 'a', { stopType: 'both' }),
]) {
  assert.equal(list[0].stopType, 'pickup');
  assert.equal(list.at(-1)?.stopType, 'drop');
}
console.log('Workflow checks passed');
