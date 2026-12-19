// THE WIREFRAME BUTTON: the monster as the viewer draws it, with every triangle's edges drawn over it in solid white
// (Raven, 2026-12-19: "All Edges, Filled with Monster Textures; solid white for the time being"). It is the button's first
// press; the second is the older see-through `material.wireframe` (render/material.js setWire), the third is off. The technique is the WipEout ship viewer's filled wireframe (fill pushed back with
// polygonOffset(1, 1), then 1-pixel GL lines on a LEQUAL depth test, so the near side hides the far side's lines), with
// the monster's own render as the fill. Tried first in F:\Monster Hunter Extractions\MHGU-Wireframe-Test.
//
// A PASS OF ITS OWN, AFTER THE FRAME. The page renders as always (the composer included); then render() clears depth and
// draws, from a second scene that shares the monster's geometry and skeletons: (1) the monster depth-only, pushed back,
// (2) the lines. Nothing in the viewer's scene or its materials is touched. What follows from that:
//   * the lines are not blurred, graded or bent by the Effects panel or a fisheye / anamorphic lens: they are drawn
//     through the plain camera, over the finished picture;
//   * only the monster hides lines: a background's ground or an effect in front of it does not;
//   * a cutout card (fur, a wing membrane) shows its whole triangles, and hides lines behind its cut-away parts.
// ONLY REAL TRIANGLES: the game's strips hold zero-area triangles joining one strip to the next, whose sides would draw
// long lines through empty space.
import * as THREE from 'three';

const SKIN_VS = `
#include <common>
#include <skinning_pars_vertex>
void main() {
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
}`;
const FLAT_FS = `uniform vec3 uCol; void main() { gl_FragColor = vec4(uCol, 1.0); }`;
const flat = (rgb, extra) => new THREE.ShaderMaterial({ vertexShader: SKIN_VS, fragmentShader: FLAT_FS,
  uniforms: { uCol: { value: new THREE.Vector3(...rgb) } }, side: THREE.DoubleSide, toneMapped: false, ...extra });

// createWireOverlay({ renderer, scene, isMonster }) -> { render(cam, distance), tidy() }
//   isMonster(mesh): whether a mesh of `scene` is part of the monster (the page tests its material against monsterMats)
export function createWireOverlay({ renderer, scene, isMonster }) {
  const depthMat = flat([0, 0, 0], { colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const lineMat = flat([1, 1, 1], {});     // written as given: no colour-space step, so white is white in either colour space
  const own = new THREE.Scene(); own.matrixWorldAutoUpdate = false;
  let parts = [], key = '';

  const shown = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };

  function twin(src, geometry, material, lines) {   // the same skinned mesh, drawn with another material or as lines
    const m = src.isSkinnedMesh ? new THREE.SkinnedMesh(geometry, material) : new THREE.Mesh(geometry, material);
    if (src.isSkinnedMesh) m.bind(src.skeleton, src.bindMatrix);
    if (lines) { m.isMesh = false; m.isLine = true; m.isLineSegments = true; }   // three.js then issues gl.LINES, skinned like the fill
    m.frustumCulled = false; m.matrixAutoUpdate = false;
    return m;
  }

  function build(list) {
    for (const p of parts) { own.remove(p.fill, p.line); p.lineGeo.dispose(); }
    parts = list.map(src => {
      const g = src.geometry, pos = g.attributes.position;
      const ix = g.index ? g.index.array : Uint32Array.from({ length: pos.count }, (_, i) => i), all = [];
      const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      for (let t = 0; t + 2 < ix.length; t += 3) {
        for (let k = 0; k < 3; k++) P[k].fromBufferAttribute(pos, ix[t + k]);
        if (P[1].sub(P[0]).cross(P[2].sub(P[0])).lengthSq() < 1e-20) continue;       // a strip's joining triangle
        all.push(ix[t], ix[t + 1], ix[t + 1], ix[t + 2], ix[t + 2], ix[t]);
      }
      const lineGeo = new THREE.BufferGeometry();
      for (const k of ['position', 'skinIndex', 'skinWeight']) if (g.attributes[k]) lineGeo.setAttribute(k, g.attributes[k]);
      lineGeo.setIndex(new THREE.BufferAttribute(new Uint32Array(all), 1));
      const fill = twin(src, g, depthMat, false), line = twin(src, lineGeo, lineMat, true);
      // EVERY part's depth first, then every part's lines. The fill writes no colour here, so it cannot paint over a line
      // already drawn: taken part by part (the WipEout order, where the fill is a colour), an earlier part's lines showed
      // through every later part in front of them
      fill.renderOrder = 0; line.renderOrder = 1;
      own.add(fill, line);
      return { src, fill, line, lineGeo };
    });
  }

  // THE SEE-THROUGH LOOK'S STRAY LINES (Raven, 2026-12-19): `material.wireframe` draws the sides of every triangle in the
  // index, and about half of a monster's are a strip's zero-area joining triangles (Volvidon's body: 2,717 of 5,133) --
  // each is a line from the end of one strip to the start of the next. They cover no pixel as triangles, so taking them
  // out of the index changes nothing but the wireframe. Once per geometry, the first time it is drawn as wireframe; the
  // new index carries a higher version, which is what makes three.js rebuild its wireframe lines.
  const tidied = new WeakSet();
  function tidy() {
    scene.traverse(o => {
      const g = o.isMesh && o.geometry, m = o.material;
      if (!g || !g.index || tidied.has(g) || !(Array.isArray(m) ? m.some(x => x.wireframe) : m && m.wireframe)) return;
      tidied.add(g);
      const pos = g.attributes.position, ix = g.index.array, keep = [];
      if (!pos || g.groups.length || g.drawRange.count !== Infinity) return;     // ranges count index entries: left alone
      const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      for (let t = 0; t + 2 < ix.length; t += 3) {
        for (let k = 0; k < 3; k++) P[k].fromBufferAttribute(pos, ix[t + k]);
        if (P[1].sub(P[0]).cross(P[2].sub(P[0])).lengthSq() < 1e-20) continue;
        keep.push(ix[t], ix[t + 1], ix[t + 2]);
      }
      if (keep.length === ix.length) return;
      const next = new THREE.BufferAttribute(new ix.constructor(keep), 1);
      next.version = g.index.version + 1;
      g.setIndex(next);
    });
  }

  return {
    tidy,
    // after the frame's own render. `distance`: the camera's distance to what it looks at -- the near plane comes in to
    // 1/50 of it for this pass, as the stage's 0.001 leaves the depth buffer too coarse to keep far-side lines hidden
    render(cam, distance) {
      const list = [];
      scene.traverse(o => { if (o.isMesh && isMonster(o) && shown(o)) list.push(o); });
      const k = list.map(o => o.uuid + o.geometry.uuid).join();
      if (k !== key) { build(list); key = k; }
      if (!parts.length) return;
      for (const p of parts) for (const m of [p.fill, p.line]) {
        m.matrixWorld.copy(p.src.matrixWorld);
        if (m.isSkinnedMesh) m.bindMatrixInverse.copy(p.src.bindMatrixInverse);
      }
      const near = cam.near, auto = renderer.autoClear;
      if (cam.isPerspectiveCamera) { cam.near = Math.max(near, distance * 0.02); cam.updateProjectionMatrix(); }
      renderer.setRenderTarget(null);
      renderer.autoClear = false; renderer.clearDepth();
      renderer.render(own, cam);
      renderer.autoClear = auto;
      if (cam.isPerspectiveCamera) { cam.near = near; cam.updateProjectionMatrix(); }
    },
  };
}
