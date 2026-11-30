import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARCHETYPES } from '../src/config/content';
import { passengerLook } from '../src/gameplay/Guests';
import { addHead, addTorso } from '../src/world/CharacterParts';
import { figureOf } from '../src/world/CharacterView';
import { GeoBuilder } from '../src/world/geo';
import { weldVertices } from '../src/world/weld';

/** The fast weld must give exactly what three.js's mergeVertices gives: the same vertices, order and index. */
function same(g: THREE.BufferGeometry): void {
  const a = mergeVertices(g, 1e-4);
  const b = weldVertices(g, 1e-4);
  expect(Object.keys(b.attributes)).toEqual(Object.keys(a.attributes));
  for (const name of Object.keys(a.attributes)) {
    expect(Array.from((b.getAttribute(name) as THREE.BufferAttribute).array), name).toEqual(Array.from((a.getAttribute(name) as THREE.BufferAttribute).array));
  }
  expect(Array.from(b.getIndex()!.array)).toEqual(Array.from(a.getIndex()!.array));
}

describe('fast vertex weld (final audit B03)', () => {
  it('matches mergeVertices on every head and body of a range of passengers', () => {
    for (const archetype of ARCHETYPES.slice(0, 10)) {
      for (const v of [0, 2]) {
        const f = figureOf(passengerLook(archetype, v));
        const head = new GeoBuilder();
        addHead(head, f);
        same(head.build());
        const body = new GeoBuilder();
        addTorso(body, f);
        same(body.build());
      }
    }
  });

  it('matches on plain shapes and keeps groups', () => {
    const g = new GeoBuilder().sphere(0, 1, 0, 0.3, '#FF0000', 2).cylinder(0, 0, 0, 0.2, 0.2, 1, '#00FF00', 12).rounded(0, 0, 0, 1, 1, 1, 0.1, '#0000FF').build();
    same(g);
    const s = new THREE.SphereGeometry(1, 16, 12).toNonIndexed();
    same(s);
  });
});
