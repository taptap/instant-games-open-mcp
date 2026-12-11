/**
 * High-detail four-view sheets for the 5-model sprite-stacking fleet.
 * Each model is sculpted on a 3D voxel grid with dark outlines/panel seams, visible wheel wells,
 * bevel highlights, and iconic silhouettes, then projected into the exact 顶视 / 侧视 / 正视 / 后视
 * sheet layout so the shared four-view carver cuts every vehicle identically.
 */
export interface VehicleSpec {
  id: string;
  label: string;
  w: number;
  length: number;
  height: number;
  scale: number;
  note: string;
}

export function makeFleet() {
  const specs: VehicleSpec[] = [
    {
      id: 'coupe',
      label: '小跑车',
      w: 25,
      length: 39,
      height: 15,
      scale: 1,
      note: '原版油画四视图，车头朝下。',
    },
    {
      id: 'police',
      label: '美式警车',
      w: 27,
      length: 42,
      height: 18,
      scale: 1,
      note: '黑白拦截警车：前防撞牛栏、外露宽胎、车门模糊 P 徽标与红蓝宽灯条。',
    },
    {
      id: 'armored',
      label: '移动堡垒',
      w: 31,
      length: 46,
      height: 24,
      scale: 1.05,
      note: '重装移动堡垒原型：前推土撞铲、6 巨轮外扩、双层装甲射孔舱与顶置双管机枪塔。',
    },
    {
      id: 'tank',
      label: '天启坦克',
      w: 33,
      length: 48,
      height: 22,
      scale: 1.08,
      note: '双管重型坦克原型：分体四履带宽底盘、红灰重甲、超长双主炮与防空导弹巢。',
    },
    {
      id: 'mech',
      label: '高达机甲',
      w: 31,
      length: 28,
      height: 42,
      scale: 0.94,
      note: '42 层经典三色机甲：红靴白腿、蓝胸黄散热口、金色 V 字天线、十字盾与光束步枪。',
    },
  ];

  function surface(width: number, height: number) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function body(spec: VehicleSpec) {
    const { w, length, height } = spec;
    const grid = new Int16Array(w * length * height).fill(-1);
    const palette: number[][] = [];
    const ink = (r: number, g: number, b: number) => (palette.push([r, g, b]), palette.length - 1);
    const at = (x: number, y: number, z: number) => (z * length + y) * w + x;
    const set = (x: number, y: number, z: number, c: number) => {
      if (x >= 0 && x < w && y >= 0 && y < length && z >= 0 && z < height) grid[at(x, y, z)] = c;
    };
    const box = (
      x: number,
      x2: number,
      y: number,
      y2: number,
      z: number,
      z2: number,
      c: number
    ) => {
      for (let k = Math.max(0, z); k < Math.min(height, z2); k++)
        for (let j = Math.max(0, y); j < Math.min(length, y2); j++)
          for (let i = Math.max(0, x); i < Math.min(w, x2); i++) grid[at(i, j, k)] = c;
    };
    const clear = (x: number, x2: number, y: number, y2: number, z: number, z2: number) =>
      box(x, x2, y, y2, z, z2, -1);
    // Draw a crisp cylindrical wheel protruding along X (x0..x1) centered at (cy, cz) with radius r
    const wheel = (
      x0: number,
      x1: number,
      cy: number,
      cz: number,
      r: number,
      tyreC: number,
      treadC: number,
      rimC: number,
      hubC: number
    ) => {
      const r2 = r * r;
      const rimR2 = r * 0.56 * (r * 0.56);
      const hubR2 = r * 0.24 * (r * 0.24);
      for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) {
        for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
          const dy = y - cy,
            dz = z - cz,
            d2 = dy * dy + dz * dz;
          if (d2 > r2) continue;
          for (let x = x0; x < x1; x++) {
            const outer = x === x0 || x === x1 - 1;
            let c = (y + z) % 2 === 0 ? tyreC : treadC;
            if (outer && d2 <= hubR2) c = hubC;
            else if (outer && d2 <= rimR2) c = rimC;
            set(x, y, z, c);
          }
        }
      }
    };
    return { grid, palette, ink, set, box, clear, wheel, spec, at };
  }

  const palettes: Record<string, (m: ReturnType<typeof body>) => void> = {
    // 1. Classic American Black-and-White Police Interceptor (27 x 42 x 18)
    police(m) {
      const { box, clear, set, wheel, ink } = m;
      const black = ink(34, 38, 46),
        blackHi = ink(62, 68, 80),
        outline = ink(20, 23, 29),
        white = ink(240, 240, 236),
        whiteSh = ink(196, 200, 208),
        glass = ink(46, 68, 86),
        glassHi = ink(118, 166, 192),
        chrome = ink(198, 206, 218),
        tyre = ink(24, 26, 32),
        tread = ink(42, 46, 54),
        rim = ink(186, 194, 206),
        gold = ink(236, 194, 78),
        red = ink(244, 58, 54),
        blue = ink(48, 138, 250),
        lamp = ink(255, 242, 184),
        amber = ink(248, 164, 48);

      // Lower chassis pan & recessed wheel wells
      box(5, 22, 4, 38, 3, 5, outline);
      // Black front clip & rear clip (classic Crown Vic / Charger black-and-white)
      box(2, 25, 3, 13, 4, 9, black);
      box(3, 24, 3, 13, 9, 10, blackHi); // trunk deck bevel
      box(2, 25, 28, 39, 4, 9, black);
      box(3, 24, 28, 39, 9, 10, blackHi); // hood bevel
      box(6, 21, 30, 38, 10, 11, black); // raised muscle hood bulge
      // White mid doors (high-contrast interceptor doors!)
      box(2, 25, 13, 28, 4, 10, white);
      box(2, 25, 13, 28, 4, 5, whiteSh); // lower door rocker shade
      // Subtle dark-blue/black waist trim & blurred "P..." emblem + gold shield on BOTH doors!
      for (const sx of [2, 24]) {
        box(sx, sx + 1, 14, 27, 6, 7, blackHi); // side interceptor stripe
        // Stylized blurred "P" + trailing bars (facing forward)
        box(sx, sx + 1, 22, 24, 7, 10, outline); // vertical stem of P
        set(sx, 21, 9, outline);
        set(sx, 20, 9, outline);
        set(sx, 20, 8, outline);
        set(sx, 21, 8, outline);
        // Blurred trailing letters (grey/black dots)
        set(sx, 18, 8, blackHi);
        set(sx, 17, 8, outline);
        set(sx, 15, 8, blackHi);
        set(sx, 14, 8, outline);
        // Tiny golden patrol shield badge near front door
        set(sx, 25, 8, gold);
        set(sx, 25, 7, gold);
        set(sx, 26, 8, gold);
      }

      // Carve clean wheel arches & mount 4 bold protruding wide wheels!
      for (const wy of [9, 32]) {
        clear(1, 5, wy - 4, wy + 5, 0, 7);
        clear(22, 26, wy - 4, wy + 5, 0, 7);
        wheel(0, 5, wy, 3.6, 3.7, tyre, tread, rim, outline);
        wheel(22, 27, wy, 3.6, 3.7, tyre, tread, rim, outline);
      }

      // Sloped windshield, cabin & rear glass with diagonal reflection highlights
      box(4, 23, 12, 28, 10, 14, glass);
      box(5, 22, 14, 26, 14, 15, whiteSh);
      box(5, 22, 15, 25, 15, 16, white); // crisp white police roof!
      // A/B/C pillars so cabin reads cleanly
      for (const px of [4, 22]) {
        box(px, px + 1, 13, 15, 10, 14, white);
        box(px, px + 1, 19, 21, 10, 14, black);
        box(px, px + 1, 26, 28, 10, 14, black);
      }
      // Diagonal sky glints on front & rear windshields
      for (let i = 0; i < 4; i++) {
        set(7 + i, 27, 11 + (i % 3), glassHi);
        set(15 + i, 27, 11 + (i % 3), glassHi);
        set(8 + i, 12, 11 + (i % 2), glassHi);
      }

      // Iconic WIDE Red-White-Blue Roof Lightbar (z=16..18)
      box(6, 21, 19, 22, 16, 17, outline); // mounting rail
      box(6, 12, 19, 22, 16, 18, red); // bright red left pod
      box(12, 15, 19, 22, 16, 18, chrome); // center white/chrome strobe
      box(15, 21, 19, 22, 16, 18, blue); // bright blue right pod

      // Heavy American Front Push Bumper (牛栏防撞杠, y=39..42)
      box(3, 24, 39, 40, 4, 7, chrome);
      box(6, 21, 40, 42, 4, 6, outline);
      box(7, 9, 40, 42, 5, 9, outline); // left vertical push bar
      box(18, 20, 40, 42, 5, 9, outline); // right vertical push bar
      box(9, 18, 41, 42, 7, 8, blackHi); // cross rail
      // Grille, Headlights & Amber turn signals
      box(9, 18, 39, 40, 6, 9, outline);
      box(4, 8, 39, 40, 6, 9, lamp);
      box(19, 23, 39, 40, 6, 9, lamp);
      box(2, 4, 38, 40, 6, 8, amber);
      box(23, 25, 38, 40, 6, 8, amber);

      // Rear bumper, wrap-around red taillights, pursuit trunk lip spoiler
      box(3, 24, 2, 3, 4, 6, chrome);
      box(3, 9, 2, 4, 6, 9, red);
      box(18, 24, 2, 4, 6, 9, red);
      box(11, 16, 2, 3, 6, 8, white); // license plate
      box(4, 23, 3, 5, 10, 11, black); // sleek black interceptor trunk lip spoiler
      box(5, 7, 3, 5, 9, 10, outline);
      box(20, 22, 3, 5, 9, 10, outline);
    },

    // 2. Heavy Battle Fortress APC (31 x 46 x 24) — inspired by RA2 Battle Fortress
    armored(m) {
      const { box, clear, set, wheel, ink } = m;
      const olive = ink(96, 114, 78),
        oliveHi = ink(132, 150, 106),
        oliveDk = ink(62, 74, 52),
        steel = ink(76, 84, 92),
        steelHi = ink(132, 142, 150),
        steelDk = ink(40, 45, 52),
        tyre = ink(26, 28, 32),
        tread = ink(46, 50, 54),
        rim = ink(136, 142, 120),
        glass = ink(64, 166, 174),
        glassDk = ink(32, 72, 82),
        hazard = ink(236, 178, 48),
        lamp = ink(255, 236, 164),
        red = ink(214, 62, 54);

      // Heavy armored belly & 6 MASSIVE protruding armored wheels (3 axles!)
      box(6, 25, 4, 41, 4, 7, steelDk);
      box(4, 27, 4, 41, 7, 13, olive);
      box(5, 26, 5, 40, 12, 14, oliveHi);
      // Heavy side armor skirts & wheel arch cutouts
      for (const wy of [9, 22, 35]) {
        clear(0, 6, wy - 4, wy + 5, 0, 9);
        clear(25, 31, wy - 4, wy + 5, 0, 9);
        wheel(0, 6, wy, 4.4, 4.4, tyre, tread, rim, steelDk);
        wheel(25, 31, wy, 4.4, 4.4, tyre, tread, rim, steelDk);
        // Thick armored wheel-arch brow above each giant tire
        box(1, 5, wy - 4, wy + 5, 9, 11, oliveDk);
        box(26, 30, wy - 4, wy + 5, 9, 11, oliveDk);
      }

      // Iconic MASSIVE Front Dozer Ram / Plow (y=41..46)
      box(2, 29, 41, 44, 4, 9, steel);
      box(2, 29, 44, 46, 3, 6, steelHi); // sharp lower bulldozer scoop
      for (let rx = 3; rx <= 27; rx += 4) {
        box(rx, rx + 2, 44, 46, 2, 8, steelDk); // vertical ram ribs/teeth
      }
      // Yellow-black hazard bumper stripe & armored headlights
      for (let hx = 4; hx < 27; hx += 2) {
        box(hx, hx + 1, 41, 42, 9, 11, (hx / 2) % 2 === 0 ? hazard : steelDk);
      }
      box(5, 9, 40, 42, 10, 12, lamp);
      box(22, 26, 40, 42, 10, 12, lamp);

      // Iconic Two-Tier Battle Fortress Bunker Cabin (z=13..20, y=8..37)
      box(5, 26, 8, 37, 13, 19, olive);
      box(6, 25, 9, 36, 19, 20, oliveHi);
      // Angled front armored bridge visor (glowing cyan slit!)
      box(7, 24, 36, 38, 15, 18, steelDk);
      box(8, 23, 37, 38, 16, 17, glass);
      // 3 Armored Firing Ports / Gun Slits along BOTH sides of the fortress!
      for (const py of [13, 21, 29]) {
        for (const sx of [5, 25]) {
          box(sx, sx + 1, py, py + 4, 15, 18, steelDk);
          box(sx, sx + 1, py + 1, py + 3, 16, 17, glass);
        }
        // Subtle armor plate seam between bays
        box(5, 26, py - 2, py - 1, 13, 19, oliveDk);
      }
      // Side armored roof rail & rear ladder/exhausts
      box(6, 7, 10, 35, 20, 21, steel);
      box(24, 25, 10, 35, 20, 21, steel);
      box(7, 10, 4, 7, 8, 19, steelDk); // left exhaust stack
      box(21, 24, 4, 7, 8, 19, steelDk); // right exhaust stack
      box(11, 20, 4, 6, 7, 12, steel); // rear armored boarding ramp
      box(5, 8, 4, 5, 9, 11, red);
      box(23, 26, 4, 5, 9, 11, red);

      // Top Command Cupola + Twin Heavy Machine Gun Turret (z=20..24)
      box(10, 21, 18, 29, 20, 23, oliveDk);
      box(11, 20, 19, 28, 23, 24, oliveHi);
      box(13, 18, 28, 30, 21, 23, steel);
      // Twin gun barrels protruding forward from cupola
      box(12, 14, 29, 39, 21, 23, steelDk);
      box(17, 19, 29, 39, 21, 23, steelDk);
      box(12, 14, 30, 38, 22, 23, steelHi);
      box(17, 19, 30, 38, 22, 23, steelHi);
      set(15, 23, 23, glassDk);
    },

    // 3. Twin-Cannon Apocalypse Tank (33 x 48 x 22) — inspired by RA2 Apocalypse Tank
    tank(m) {
      const { box, set, ink } = m;
      const hull = ink(84, 92, 98),
        hullHi = ink(128, 138, 146),
        hullDk = ink(52, 58, 66),
        track = ink(34, 38, 44),
        trackHi = ink(66, 72, 80),
        wheelC = ink(142, 134, 108),
        crimson = ink(176, 42, 42),
        crimsonHi = ink(224, 68, 58),
        gun = ink(64, 70, 78),
        gunHi = ink(154, 164, 174),
        bore = ink(20, 22, 26),
        white = ink(236, 232, 220),
        amber = ink(248, 198, 86);

      // Iconic SPLIT QUAD-TRACK WIDE CHASSIS (front pair + rear pair!)
      const trackPod = (x0: number, x1: number, y0: number, y1: number) => {
        // Track belt with serrated top/bottom cleats
        box(x0, x1, y0 + 1, y1 - 1, 0, 8, track);
        box(x0, x1, y0, y1, 2, 7, track);
        for (let y = y0; y < y1; y += 2) {
          box(x0, x1, y, y + 1, 7, 8, trackHi);
          box(x0, x1, y, y + 1, 0, 1, trackHi);
        }
        // Visible bronze/steel road wheels along outer face
        for (let y = y0 + 2; y < y1 - 2; y += 4) {
          box(x0, x1, y, y + 3, 2, 5, wheelC);
          box(x0, x1, y + 1, y + 2, 3, 4, bore);
        }
        // Heavy crimson-trimmed armored track fender on top!
        box(x0, x1, y0 + 1, y1 - 1, 8, 10, hullDk);
        box(x0 + 1, x1 - 1, y0 + 2, y1 - 2, 9, 10, crimson);
      };
      // Left front & rear track pods + Right front & rear track pods
      trackPod(0, 7, 25, 40);
      trackPod(0, 7, 5, 21);
      trackPod(26, 33, 25, 40);
      trackPod(26, 33, 5, 21);

      // Center Heavy Sloped Steel Hull (x=7..26, y=4..39)
      box(7, 26, 5, 38, 4, 11, hull);
      box(8, 25, 6, 37, 11, 12, hullHi);
      // Sloped front glacis armor + crimson war stripe + twin headlights
      box(9, 24, 37, 40, 5, 9, hullDk);
      box(11, 22, 35, 38, 10, 12, crimson);
      box(8, 11, 38, 40, 8, 10, amber);
      box(22, 25, 38, 40, 8, 10, amber);
      // Rear engine deck radiators & twin dark exhausts
      for (let ry = 6; ry <= 12; ry += 2) box(10, 23, ry, ry + 1, 11, 12, bore);
      box(8, 10, 3, 6, 6, 11, bore);
      box(23, 25, 3, 6, 6, 11, bore);

      // MASSIVE ANGULAR APOCALYPSE TURRET (z=12..20)
      box(9, 24, 13, 30, 12, 18, hull);
      box(10, 23, 14, 29, 18, 20, hullHi);
      // Crimson side armor cheek plates on turret
      box(9, 10, 15, 28, 13, 17, crimson);
      box(23, 24, 15, 28, 13, 17, crimson);
      // Turret top commander hatch + crimson stripe
      box(13, 20, 16, 22, 20, 21, hullDk);
      box(15, 18, 17, 21, 21, 22, crimsonHi);

      // Iconic TWIN LONG HEAVY CANNON BARRELS (separated clearly with gap x=15..18!)
      for (const bx of [12, 19]) {
        // Thick armored gun mantlet root
        box(bx - 1, bx + 3, 29, 33, 14, 18, hullDk);
        // Long protruding heavy barrel (y=32..47 — extends well beyond hull nose!)
        box(bx, bx + 2, 32, 47, 15, 17, gun);
        box(bx, bx + 2, 32, 45, 17, 18, gunHi); // bright metallic top highlight
        // Heavy flared muzzle brake at tip (y=45..48)
        box(bx - 1, bx + 3, 45, 48, 14, 18, hullDk);
        box(bx, bx + 2, 47, 48, 15, 17, bore); // dark cannon muzzle bore!
      }

      // Side-Mounted Anti-Air Mammoth Missile Pods on turret flanks!
      for (const mx of [6, 24]) {
        box(mx, mx + 3, 14, 22, 14, 19, hullDk);
        box(mx, mx + 3, 15, 21, 19, 20, crimson);
        // White/red missile tips peeking forward!
        set(mx + 1, 22, 17, white);
        set(mx + 1, 22, 15, white);
        set(mx + 1, 23, 17, crimsonHi);
        set(mx + 1, 23, 15, crimsonHi);
      }
    },

    // 4. Classic Tri-Color Gundam Mech (31 x 28 x 42) — RX-78 silhouette!
    mech(m) {
      const { box, set, ink } = m;
      const white = ink(242, 244, 248),
        whiteSh = ink(188, 196, 210),
        blue = ink(42, 86, 178),
        blueHi = ink(72, 124, 218),
        red = ink(218, 48, 48),
        redDk = ink(154, 30, 36),
        yellow = ink(248, 204, 56),
        joint = ink(66, 74, 88),
        dark = ink(38, 44, 54),
        visor = ink(76, 246, 168),
        saber = ink(255, 142, 186);

      // LEFT & RIGHT HEROIC GUNDAM LEGS (x=6..13 & x=18..25 — clean gap in middle!)
      for (const [lo, hi] of [
        [6, 13],
        [18, 25],
      ]) {
        // Red Gundam boots with dark soles + white ankle guard
        box(lo, hi, 7, 19, 0, 2, dark);
        box(lo, hi, 8, 20, 2, 5, red);
        box(lo + 1, hi - 1, 10, 18, 5, 7, whiteSh);
        // Flared white lower-leg shin armor + forward knee cap
        box(lo, hi, 9, 17, 7, 15, white);
        box(lo + 1, hi - 1, 16, 18, 12, 16, whiteSh); // knee guard
        // Dark grey knee joint + white thigh
        box(lo + 1, hi - 1, 10, 16, 15, 17, joint);
        box(lo + 1, hi - 1, 10, 16, 17, 22, white);
      }

      // WAIST SKIRT ARMOR (white skirts + red waist block + iconic yellow V!)
      box(7, 24, 9, 17, 21, 25, white);
      box(12, 19, 9, 18, 21, 25, red);
      set(15, 18, 22, yellow);
      set(14, 18, 23, yellow);
      set(16, 18, 23, yellow);
      box(11, 20, 10, 16, 25, 27, redDk); // waist abdomen core

      // HEROIC ROYAL BLUE CHEST + RED COCKPIT + TWIN YELLOW CHEST VENTS (z=26..34)
      box(8, 23, 9, 18, 26, 33, blue);
      box(9, 22, 10, 17, 33, 34, blueHi);
      // Central red cockpit hatch
      box(13, 18, 16, 19, 27, 32, red);
      // Iconic twin yellow chest air vents!
      box(9, 12, 17, 19, 29, 32, yellow);
      box(19, 22, 17, 19, 29, 32, yellow);
      // White collar trim
      box(11, 20, 10, 16, 33, 35, white);

      // WIDE SQUARE WHITE SHOULDER PAULDRONS + ARMS
      for (const [slo, shi] of [
        [2, 8],
        [23, 29],
      ]) {
        box(slo, shi, 9, 17, 29, 35, white);
        box(slo, shi, 9, 17, 29, 30, whiteSh);
        // Upper arm & elbow joint
        box(slo + 1, shi - 1, 10, 16, 24, 29, whiteSh);
        box(slo + 1, shi - 1, 10, 16, 22, 24, joint);
      }

      // LEFT FOREARM (x=1..6) + ICONIC RED/WHITE/YELLOW CROSS GUNDAM SHIELD (front-facing guard stance!)
      box(2, 6, 11, 18, 19, 23, white);
      // Front-facing classic RX-78 shield (x=0..7, y=18..21, z=15..30) -> crisp cross visible in Front & Top!
      box(0, 7, 18, 21, 15, 30, white); // white shield border
      box(1, 6, 19, 21, 16, 29, red); // crimson shield plate
      box(3, 4, 20, 21, 19, 27, yellow); // yellow cross vertical
      box(2, 5, 20, 21, 22, 24, yellow); // yellow cross horizontal
      box(2, 5, 20, 21, 27, 29, dark); // shield viewing slit

      // RIGHT FOREARM (x=24..29) + PROTRUDING BEAM RIFLE!
      box(24, 28, 11, 19, 20, 24, white);
      // Beam Rifle barrel pointing boldly forward (y=16..28)
      box(25, 28, 16, 27, 22, 25, dark);
      box(25, 28, 17, 26, 24, 25, joint);
      box(26, 27, 18, 24, 25, 26, yellow); // yellow targeting scope!
      box(26, 27, 26, 28, 23, 24, visor); // glowing beam muzzle tip

      // REAR THRUSTER BACKPACK + TWIN BEAM SABER HILTS (y=4..9)
      box(9, 22, 5, 9, 26, 34, joint);
      box(11, 14, 4, 6, 25, 28, dark); // left vernier nozzle
      box(17, 20, 4, 6, 25, 28, dark); // right vernier nozzle
      // Iconic twin white beam saber hilts rising behind shoulders!
      box(9, 11, 5, 7, 33, 39, white);
      box(20, 22, 5, 7, 33, 39, white);
      set(10, 6, 39, saber);
      set(21, 6, 39, saber);

      // ICONIC WHITE GUNDAM HEAD + GREEN VISOR + RED CHIN + GOLDEN V-FIN (z=34..42)!
      box(12, 19, 10, 17, 34, 40, white);
      box(14, 17, 16, 18, 34, 36, red); // red chin guard
      box(12, 19, 16, 18, 36, 38, dark); // eye recess
      box(13, 15, 17, 18, 36, 38, visor); // left glowing green eye
      box(16, 18, 17, 18, 36, 38, visor); // right glowing green eye
      box(14, 17, 11, 18, 39, 41, red); // head crest sensor
      // Wide Iconic Golden V-Fin Antenna (z=38..42, sweeping out left & right!)
      box(14, 17, 17, 19, 38, 40, red); // red forehead gem
      for (let step = 1; step <= 5; step++) {
        set(14 - step, 18, 38 + Math.floor(step * 0.7), yellow);
        set(14 - step, 17, 38 + Math.floor(step * 0.7), yellow);
        set(16 + step, 18, 38 + Math.floor(step * 0.7), yellow);
        set(16 + step, 17, 38 + Math.floor(step * 0.7), yellow);
      }
    },
  };

  function renderModel(id: string) {
    const spec = specs.find((s) => s.id === id);
    if (!spec) throw Error('未知车型：' + id);
    const model = body(spec),
      { w, length, height } = spec,
      palette = model.palette;
    palettes[id](model);
    const sheet = surface(3 * w + length + 12, Math.max(length, height));
    const ctx = sheet.getContext('2d')!;
    const image = ctx.createImageData(sheet.width, sheet.height);
    const shade = [1, 0.84, 0.94, 0.88];
    function put(px: number, py: number, ci: number, face: number) {
      const rgb = palette[ci];
      if (!rgb || px < 0 || py < 0 || px >= sheet.width || py >= sheet.height) return;
      const d = 4 * (py * sheet.width + px),
        k = shade[face];
      image.data[d] = Math.round(rgb[0] * k);
      image.data[d + 1] = Math.round(rgb[1] * k);
      image.data[d + 2] = Math.round(rgb[2] * k);
      image.data[d + 3] = 255;
    }
    // 顶视 keeps the sheet's row order, so the nose sits at the bottom of the view.
    for (let y = 0; y < length; y++)
      for (let x = 0; x < w; x++)
        for (let z = height - 1; z >= 0; z--) {
          const c = model.grid[model.at(x, y, z)];
          if (c >= 0) {
            put(x, y, c, 0);
            break;
          }
        }
    // 侧视 (facing left -> right mapped to nose on left in views_to_slices convention)
    for (let z = 0; z < height; z++) {
      const row = height - 1 - z;
      for (let y = 0; y < length; y++)
        for (let x = w - 1; x >= 0; x--) {
          const c = model.grid[model.at(x, y, z)];
          if (c >= 0) {
            put(w + 4 + length - 1 - y, row, c, 1);
            break;
          }
        }
      // 正视
      for (let x = 0; x < w; x++)
        for (let y = length - 1; y >= 0; y--) {
          const c = model.grid[model.at(x, y, z)];
          if (c >= 0) {
            put(w + length + 8 + x, row, c, 2);
            break;
          }
        }
      // 后视
      for (let x = 0; x < w; x++)
        for (let y = 0; y < length; y++) {
          const c = model.grid[model.at(x, y, z)];
          if (c >= 0) {
            put(2 * w + length + 12 + w - 1 - x, row, c, 3);
            break;
          }
        }
    }
    ctx.putImageData(image, 0, 0);
    return { sheet, model, spec };
  }

  function paint(id: string) {
    return renderModel(id).sheet;
  }

  /**
   * Build a complete CarAsset (4-view sheet + exact zero-ghosting Z-layer slices & atlas)
   * directly from the sculpted 3D voxel grid so asymmetric parts (twin barrels, shield, V-fin)
   * stay razor sharp without 4-view visual-hull overlap artifacts.
   */
  function build(id: string) {
    const { sheet, model, spec } = renderModel(id);
    const { w, length, height } = spec;
    const { grid, palette, at } = model;
    const boxes = [
      [0, 0, w, length],
      [w + 4, 0, length, height],
      [w + length + 8, 0, w, height],
      [2 * w + length + 12, 0, w, height],
    ];
    const atlas = surface(w * height, length);
    const ag = atlas.getContext('2d')!;
    const layers: HTMLCanvasElement[] = [];
    const filled = (x: number, y: number, z: number) =>
      x >= 0 && x < w && y >= 0 && y < length && z >= 0 && z < height && grid[at(x, y, z)] >= 0;

    for (let z = 0; z < height; z++) {
      const cell = surface(w, length);
      const cg = cell.getContext('2d')!;
      const img = cg.createImageData(w, length);
      // Gentle height gradient so lower layers ground naturally while top bevels pop
      const zAo = 0.89 + 0.11 * (z / Math.max(1, height - 1));
      for (let y = 0; y < length; y++) {
        for (let x = 0; x < w; x++) {
          const ci = grid[at(x, y, z)];
          if (ci < 0) continue;
          const rgb = palette[ci];
          if (!rgb) continue;
          const topOpen = !filled(x, y, z + 1);
          const frontOpen = !filled(x, y + 1, z);
          const sideOpen = !filled(x - 1, y, z) || !filled(x + 1, y, z);
          let k = topOpen ? 1.02 : frontOpen ? 0.94 : sideOpen ? 0.87 : 0.82;
          k = Math.min(1.06, k * zAo);
          const d = 4 * (y * w + x);
          img.data[d] = Math.min(255, Math.round(rgb[0] * k));
          img.data[d + 1] = Math.min(255, Math.round(rgb[1] * k));
          img.data[d + 2] = Math.min(255, Math.round(rgb[2] * k));
          img.data[d + 3] = 255;
        }
      }
      cg.putImageData(img, 0, 0);
      ag.drawImage(cell, z * w, 0);
      layers.push(cell);
    }
    return { sheet, atlas, layers, boxes, spec };
  }

  return { specs, paint, build };
}
