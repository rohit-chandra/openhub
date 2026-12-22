import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** three.js as a visual sees it: the global `THREE`, with the two extras models reach for most. */
(globalThis as Record<string, unknown>).THREE = { ...THREE, OrbitControls, RoundedBoxGeometry };
