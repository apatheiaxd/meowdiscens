// Latar peta: jaringan saraf yang jauh di belakang bola, bintang, atau polos.
// Akson yang melengkung (titik kendali acak di dalam kerucut 45 derajat) dan terangnya yang acak tiap ruas diserap dari axon.js dan neuralnet.js
// Neural-Network (nxxcxx, MIT, lihat LICENSE-neural-network). Ditambah: cabang pendek di tiap sel, kabut warna, dan redup di belakang bola supaya latarnya tidak dikira garis hubungan.
import { BackSide, BufferAttribute, BufferGeometry, Color, CubicBezierCurve3, Group, LineSegments, Mesh, Points, ShaderMaterial, SphereGeometry, Vector3, type Material, type PerspectiveCamera, type PointsMaterial, type Scene } from 'three';
import { buildStarfield, type Twinkler } from './galaxy/render/starfield';
import type { PilihanPeta } from './pilihan';

/** Satuannya jarak kamera ke tengah peta, jadi latarnya selalu mengelilingi kamera, selalu di belakang bola, dan sama rapatnya di peta sebesar apa pun. */
const DEKAT = 3, JAUH = 6;
const SEL = 210;
const CABANG = 5;
const PUTAR = 0.006;

const acak = (benih: number) => () => (benih = (benih * 16807) % 2147483647) / 2147483647;

/** Titik kendali: ke arah `ke`, menyimpang paling banyak 45 derajat. */
function kendali(dari: Vector3, ke: Vector3, panjang: number, r: () => number): Vector3 {
  const arah = ke.clone().sub(dari).normalize();
  const z = Math.SQRT1_2 + r() * (1 - Math.SQRT1_2), putar = r() * 2 * Math.PI, sisi = Math.sqrt(1 - z * z);
  const u = new Vector3(arah.z, arah.x, arah.y).cross(arah).normalize(), v = u.clone().cross(arah);
  return arah.multiplyScalar(z).addScaledVector(u, sisi * Math.cos(putar)).addScaledVector(v, sisi * Math.sin(putar)).multiplyScalar(panjang).add(dari);
}

/** Letak sel, ukurannya, dan ruas garisnya beserta terang tiap ujung ruas. */
export function jaringanSaraf(banyak = SEL): { sel: Float32Array; besar: Float32Array; ruas: Float32Array; terang: Float32Array } {
  const r = acak(7919), ruas: number[] = [], terang: number[] = [];
  const garis = (a: Vector3, b: Vector3, n: number, dari: number, ke: number): Vector3 => {
    const p = a.distanceTo(b) / (1.5 + 2.5 * r());
    const titik = new CubicBezierCurve3(a, kendali(a, b, p, r), kendali(b, a, p, r), b).getPoints(n);
    for (let i = 0; i < n; i++) {
      ruas.push(...titik[i].toArray(), ...titik[i + 1].toArray());
      const acakan = 0.6 + 0.4 * r();
      terang.push((dari + ((ke - dari) * i) / n) * acakan, (dari + ((ke - dari) * (i + 1)) / n) * acakan);
    }
    return titik[Math.floor(n / 2)];
  };
  const arah = () => new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
  // Disebar merata (spiral emas), digeser acak, dengan kedalaman yang berbeda-beda.
  const sel = Array.from({ length: banyak }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / banyak, k = Math.sqrt(1 - y * y), t = i * Math.PI * (3 - Math.sqrt(5));
    return new Vector3(k * Math.cos(t), y, k * Math.sin(t)).addScaledVector(arah(), 0.09).normalize().multiplyScalar(DEKAT + (JAUH - DEKAT) * Math.cbrt(r()));
  });
  sel.forEach((s, i) => {
    for (let c = 0; c < CABANG; c++) {
      const ujung = s.clone().addScaledVector(arah(), 0.25 + 0.55 * r());
      const tengah = garis(s, ujung, 7, 1, 0);
      garis(tengah, tengah.clone().add(ujung).sub(s).lerp(tengah.clone().addScaledVector(arah(), 0.4), 0.6), 5, 0.5, 0);
    }
    const dekat = sel.map((x, j) => [j, x.distanceTo(s)]).filter(([j]) => j > i).sort((a, b) => a[1] - b[1]).slice(0, 2);
    for (const [j, d] of dekat) if (d < 2) garis(s, sel[j], 14, 0.55, 0.55);
  });
  return { sel: Float32Array.from(sel.flatMap((s) => s.toArray())), besar: Float32Array.from(sel, () => 0.03 + 0.08 * r() ** 3), ruas: Float32Array.from(ruas), terang: Float32Array.from(terang) };
}

const LETAK = /* glsl */ `
uniform vec3 uBola;      // letak bola di layar (x, y) dan jari-jarinya, dalam setengah tinggi layar
uniform float uRasio;
float redup(vec4 p) {
  float d = length(vec2(p.x * uRasio, p.y) / p.w - uBola.xy) / uBola.z;
  return mix(0.2, 1.0, smoothstep(0.8, 1.3, d));
}`;
const GARIS_VERT = /* glsl */ `
attribute float aTerang; varying float vTerang; ${LETAK}
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vTerang = aTerang * redup(gl_Position);
}`;
const GARIS_FRAG = /* glsl */ `
uniform vec3 uWarna; uniform float uTerang; varying float vTerang;
void main() { gl_FragColor = vec4(uWarna, vTerang * uTerang); }`;
const SEL_VERT = /* glsl */ `
attribute float aBesar; uniform float uPiksel; varying float vTerang; ${LETAK}
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(2.0, aBesar * uPiksel / max(-mv.z, 0.1) * length(modelMatrix[0].xyz));
  vTerang = redup(gl_Position);
}`;
const SEL_FRAG = /* glsl */ `
uniform vec3 uWarna; uniform float uTerang; varying float vTerang;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(uWarna, (smoothstep(0.55, 0.25, r) + 0.45 * smoothstep(1.0, 0.0, r)) * vTerang * uTerang);
}`;
const KABUT_VERT = /* glsl */ `
varying vec3 vArah;
void main() { vArah = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const KABUT_FRAG = /* glsl */ `
varying vec3 vArah; uniform vec3 uWarna; uniform vec3 uWarna2; uniform float uTerang;
float gumpal(vec3 a, vec3 b, float s) { return exp(s * (dot(a, normalize(b)) - 1.0)); }
void main() {
  vec3 a = normalize(vArah);
  float x = gumpal(a, vec3(0.9, 0.3, 0.4), 5.0) + 0.8 * gumpal(a, vec3(-0.6, -0.4, 0.8), 6.0) + 0.7 * gumpal(a, vec3(-0.3, 0.5, -0.9), 4.0);
  float y = gumpal(a, vec3(-0.9, 0.2, -0.1), 5.0) + 0.8 * gumpal(a, vec3(0.4, -0.5, -0.8), 6.0) + 0.7 * gumpal(a, vec3(0.2, 0.7, 0.8), 5.0);
  float butir = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;      // butiran halus, supaya peralihannya tidak bergaris
  gl_FragColor = vec4((uWarna * x + uWarna2 * y) / max(x + y, 0.001), clamp((x + y) * uTerang + butir * 0.006, 0.0, 1.0));
}`;

export class Latar {
  private readonly grup = new Group();
  private jenis: PilihanPeta['latar'] = 'polos';
  private kelip: Twinkler | null = null;
  private readonly seragam = { uBola: { value: new Vector3(0, 0, 1) }, uRasio: { value: 1 }, uPiksel: { value: 1 } };
  private readonly v = new Vector3();

  constructor(private readonly layar: Scene) {
    layar.add(this.grup);
  }

  atur(jenis: PilihanPeta['latar'], terang: number, gelap: boolean): void {
    if (jenis !== this.jenis) {
      this.kosongkan();
      this.jenis = jenis;
      if (jenis === 'saraf') this.saraf();
      else if (jenis === 'bintang') this.bintang();
    }
    this.grup.visible = jenis !== 'polos' && terang > 0;
    for (const o of this.grup.children) {
      const m = (o as Mesh).material as ShaderMaterial & PointsMaterial;
      if (m.uniforms) {
        const kabut = o.name === 'kabut';
        m.uniforms.uWarna.value.set(gelap ? (kabut ? '#5b3fb0' : o.name === 'sel' ? '#b9a6ff' : '#8f80d8') : kabut ? '#cbbcf4' : '#6b52c4');
        m.uniforms.uWarna2?.value.set(gelap ? '#1f6f86' : '#b5dfe6');
        m.uniforms.uTerang.value = terang * (kabut ? (gelap ? 0.16 : 0.6) : o.name === 'sel' ? 0.85 : gelap ? 0.68 : 0.95);
      } else {
        m.opacity = Math.min(1, 0.62 * terang);
        m.color.set(gelap ? '#ffffff' : '#4b4470');
      }
    }
  }

  private bahan(vertexShader: string, fragmentShader: string): ShaderMaterial {
    return new ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false, uniforms: { ...this.seragam, uWarna: { value: new Color() }, uTerang: { value: 1 } } });
  }

  private pasang(o: Points | LineSegments | Mesh, nama: string, urutan: number): void {
    o.name = nama;
    o.renderOrder = urutan;
    o.frustumCulled = false;
    this.grup.add(o);
  }

  private saraf(): void {
    const j = jaringanSaraf();
    const g = new BufferGeometry().setAttribute('position', new BufferAttribute(j.ruas, 3)).setAttribute('aTerang', new BufferAttribute(j.terang, 1));
    const s = new BufferGeometry().setAttribute('position', new BufferAttribute(j.sel, 3)).setAttribute('aBesar', new BufferAttribute(j.besar, 1));
    const kabut = this.bahan(KABUT_VERT, KABUT_FRAG);
    kabut.side = BackSide;
    kabut.uniforms.uWarna2 = { value: new Color() };
    this.pasang(new Mesh(new SphereGeometry(JAUH + 1, 24, 16), kabut), 'kabut', -4);
    this.pasang(new LineSegments(g, this.bahan(GARIS_VERT, GARIS_FRAG)), 'garis', -3);
    this.pasang(new Points(s, this.bahan(SEL_VERT, SEL_FRAG)), 'sel', -2);
  }

  /** Bintang Galaxy View, dengan ruangnya sendiri supaya kabut kedalaman petanya tidak menutupnya. */
  private bintang(): void {
    const { group, twinkler } = buildStarfield(JAUH, 0.7);
    this.kelip = twinkler;
    for (const o of [...group.children] as Points[]) {
      Object.assign(o.material as PointsMaterial, { fog: false, depthTest: false });
      this.pasang(o, 'bintang', -2);
    }
  }

  /** Dipanggil sebelum tiap gambar. `jari` = jari-jari bola di ruang peta, `tinggi` = tinggi kanvas dalam piksel layar. */
  selaras(kamera: PerspectiveCamera, tengah: Vector3, jari: number, tinggi: number, detik: number, putar: boolean): void {
    if (!this.grup.visible) return;
    this.grup.position.copy(tengah);
    this.grup.scale.setScalar(Math.max(1, kamera.position.distanceTo(tengah)));
    if (putar) this.grup.rotation.y += PUTAR * detik;
    this.kelip?.update(detik, 0.4);
    const f = 1 / Math.tan((kamera.fov * Math.PI) / 360), jauh = kamera.position.length();
    const di = this.v.set(0, 0, 0).project(kamera);
    this.seragam.uRasio.value = kamera.aspect;
    this.seragam.uPiksel.value = (tinggi * f) / 2;
    // Kamera di dalam bola: seluruh latarnya redup, supaya yang terbaca datanya.
    if (jauh <= jari * 1.05 || di.z > 1) this.seragam.uBola.value.set(0, 0, 100);
    else this.seragam.uBola.value.set(di.x * kamera.aspect, di.y, (jari * f) / Math.sqrt(jauh * jauh - jari * jari));
  }

  private kosongkan(): void {
    for (const o of [...this.grup.children] as Mesh[]) {
      const m = o.material as Material & { map?: { dispose(): void } | null };
      o.geometry.dispose();
      m.map?.dispose();
      m.dispose();
      o.removeFromParent();
    }
    this.kelip = null;
  }

  lepas(): void {
    this.kosongkan();
    this.layar.remove(this.grup);
  }
}
