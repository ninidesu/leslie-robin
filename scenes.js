// The same scene builder runs in a dedicated worker or on a legacy browser's main thread.
async function createVanity(canvas) {
    let reduce = false;
    function textureCanvas(width, height) {
      if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
      const surface = document.createElement("canvas");
      surface.width = width;
      surface.height = height;
      return surface;
    }
    const T = THREE;
    // Precomputed once with Three r128 PMREMGenerator from the warm studio gradient.
    // Alpha stores the RGBE exponent and must never premultiply the colour channels.
    const response = await fetch("assets/images/studio-rgbe.png");
    if (!response.ok) throw new Error("Could not load studio reflections");
    const reflections = await createImageBitmap(await response.blob(), {
      premultiplyAlpha:"none", colorSpaceConversion:"none"
    });
    const V2 = (x,y) => new T.Vector2(x,y);
    const lathe = (pts, seg=64) => new T.LatheGeometry(pts.map(([x,y]) => V2(x,y)), seg);
    const M = {
      glass: () => new T.MeshPhysicalMaterial({color:0xb26f3c, roughness:0.08, clearcoat:1, clearcoatRoughness:0.05, transparent:true, opacity:0.5, side:T.DoubleSide, depthWrite:false}),
      serum: () => new T.MeshStandardMaterial({color:0xd18a45, roughness:0.25, transparent:true, opacity:0.85}),
      gold: new T.MeshStandardMaterial({color:0xc9a36a, metalness:0.85, roughness:0.28}),
      taupe: new T.MeshStandardMaterial({color:0x9b7a66, roughness:0.55}),
      cream: new T.MeshStandardMaterial({color:0xf6f1eb, roughness:0.45}),
      stone: new T.MeshStandardMaterial({color:0xd8c9ba, roughness:0.55}),
      wood: new T.MeshStandardMaterial({color:0xb08968, roughness:0.6}),
      marble: new T.MeshPhysicalMaterial({color:0xeee5db, roughness:0.3, clearcoat:0.5})
    };


    // amber dropper bottle, base at y=-1.6, top at y=3.0
    function dropperBottle(){
      const g = new T.Group();
      const glass = new T.Mesh(lathe([[0,-1.6],[0.95,-1.6],[1.05,-1.5],[1.08,-1.2],[1.08,0.7],[1.0,1.0],[0.6,1.25],[0.42,1.32],[0.42,1.55],[0,1.55]]), M.glass());
      glass.renderOrder = 2;
      const serum = new T.Mesh(lathe([[0,-1.5],[0.96,-1.5],[1.0,-1.4],[1.0,0.25],[0,0.25]]), M.serum());
      serum.renderOrder = 1;
      const top = new T.Group();
      const collar = new T.Mesh(new T.CylinderGeometry(0.52,0.52,0.5,48), M.gold); collar.position.y = 1.72;
      const ring = new T.Mesh(new T.TorusGeometry(0.52,0.04,12,48), M.gold); ring.rotation.x = Math.PI/2; ring.position.y = 1.47;
      const bulb = new T.Mesh(lathe([[0,1.95],[0.42,1.97],[0.44,2.2],[0.4,2.6],[0.3,2.85],[0.14,2.98],[0,3.0]],48), M.taupe);
      const pipe = new T.Mesh(new T.CylinderGeometry(0.09,0.06,2.6,24), new T.MeshPhysicalMaterial({color:0xffffff, transparent:true, opacity:0.35, roughness:0.05, depthWrite:false}));
      pipe.position.y = 0.35;
      top.add(collar, ring, bulb, pipe);
      g.add(serum, glass, top);
      g.userData = {top, bulb};
      return g;
    }

    function lights(scene){
      scene.add(new T.HemisphereLight(0xfff6ee, 0xcdb29e, 0.55));
      const key = new T.DirectionalLight(0xfff8f2, 0.95); key.position.set(4,6,5); scene.add(key);
      const rim = new T.DirectionalLight(0xffe2cc, 0.7); rim.position.set(-5,2,-4); scene.add(rim);
      const glint = new T.PointLight(0xffffff, 0.6, 30); glint.position.set(2.5,1.5,4); scene.add(glint);
      return key;
    }

    function mount(fov, build){
      const renderer = new T.WebGLRenderer({canvas, antialias:true, alpha:true});
      renderer.outputEncoding = T.sRGBEncoding;
      const scene = new T.Scene(); const key = lights(scene);
      scene.environment = new T.Texture(reflections, T.CubeUVReflectionMapping);
      Object.assign(scene.environment, {
        encoding:T.RGBEEncoding, minFilter:T.NearestFilter, magFilter:T.NearestFilter,
        flipY:false, generateMipmaps:false, needsUpdate:true
      });
      const cam = new T.PerspectiveCamera(fov, 1, 0.1, 100);
      const update = build(scene, cam, renderer, key);
      // Warm unique shader variants in the worker, yielding between GPU jobs.
      const studio = new T.Scene();
      studio.environment = scene.environment;
      const variants = new Map();
      scene.traverse(node => {
        if (node.isLight) studio.add(node.clone());
        if (!node.isMesh) return;
        const m = node.material;
        const signature = [m.type, m.side, !!m.map].join("/");
        if (!variants.has(signature)) variants.set(signature, new T.Mesh(node.geometry, m));
      });
      const queue = [...variants.values()];
      variants.clear();
      let initial = true;
      return ({width, height, ratio, time, events, pose, scrolling, reduce:reducedMotion}) => {
        if (queue.length) {
          const sample = queue.pop();
          studio.add(sample);
          renderer.compile(studio, cam);
          studio.remove(sample);
          return {warming:true};
        }
        reduce = reducedMotion;
        const w = Math.round(width * ratio), h = Math.round(height * ratio);
        if (initial || canvas.width !== w || canvas.height !== h) {
          renderer.setSize(w, h, false);
          cam.aspect = w / h;
          cam.updateProjectionMatrix();
        }
        const hover = update(time, events, pose, scrolling);
        renderer.render(scene, cam);
        // Leave a frame for initial uploads and resample the preview before revealing.
        const warming = initial;
        initial = false;
        return {hover, warming};
      };
    }

    // Brands: an arched vanity with mirror lights. Tap an item to play it, drag to turn.
    return mount(26.8, (scene, cam, renderer, key) => {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = T.PCFSoftShadowMap;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
      key.castShadow = true; key.shadow.mapSize.set(1536,1536); key.shadow.radius = 4; key.shadow.bias = -0.0008;
      Object.assign(key.shadow.camera, {left:-9, right:9, top:9, bottom:-9, near:1, far:40});
      key.shadow.camera.updateProjectionMatrix();
      key.position.set(3,8,6);

      const pastel = color => new T.MeshStandardMaterial({
        color:new T.Color(color).convertSRGBToLinear(), roughness:0.55
      });
      const P = {
        lavender: pastel(0xb79ad9),
        mint: pastel(0x84c4ac),
        powderBlue: pastel(0x84b5d6),
        peach: pastel(0xf09c76),
        pearl: new T.MeshPhysicalMaterial({color:0xe6d6cd, roughness:0.3, clearcoat:0.7}),
        blush: new T.MeshStandardMaterial({color:0xc98a80, roughness:0.5}),
        rose: new T.MeshStandardMaterial({color:0xb86a72, roughness:0.45}),
        roseGold: new T.MeshStandardMaterial({color:0xe2a98f, metalness:1, roughness:0.22}),
        satin: new T.MeshPhysicalMaterial({color:0xd4878f, roughness:0.3, clearcoat:0.5}),
        leaf: new T.MeshStandardMaterial({color:0x9db394, roughness:0.6}),
        bulb: new T.MeshStandardMaterial({color:0xfff1e4, emissive:0xffd9b8, emissiveIntensity:0.8, roughness:0.3}),
        pearlBead: new T.MeshPhysicalMaterial({color:0xfffaf6, roughness:0.15, clearcoat:1})
      };
      const W = new T.Group(); scene.add(W);
      const shade = o => { o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; };

      // table: pearl top with rose gold trim, blush drawers, tapered legs
      const TOP = -1.5;
      const rounded = (w, d, h, rad) => {
        const sh = new T.Shape(), x = -w/2, y = -d/2;
        sh.moveTo(x+rad,y); sh.lineTo(x+w-rad,y); sh.quadraticCurveTo(x+w,y,x+w,y+rad); sh.lineTo(x+w,y+d-rad); sh.quadraticCurveTo(x+w,y+d,x+w-rad,y+d);
        sh.lineTo(x+rad,y+d); sh.quadraticCurveTo(x,y+d,x,y+d-rad); sh.lineTo(x,y+rad); sh.quadraticCurveTo(x,y,x+rad,y);
        const g = new T.ExtrudeGeometry(sh, {depth:h-0.04, bevelEnabled:true, bevelThickness:0.02, bevelSize:0.02, bevelSegments:4, curveSegments:16});
        g.rotateX(-Math.PI/2); g.translate(0, -h/2 + 0.02, 0); return g;
      };
      const top = new T.Mesh(rounded(7.2, 2.8, 0.22, 0.18), P.pearl); top.position.y = TOP - 0.11; W.add(top);
      const trim = new T.Mesh(rounded(7.1, 2.7, 0.05, 0.16), P.roseGold); trim.position.y = TOP - 0.24; W.add(trim);
      const apron = new T.Mesh(new T.BoxGeometry(6.8,0.75,2.5), P.blush); apron.position.y = TOP - 0.65; W.add(apron);
      [-1.75,1.75].forEach(x => {
        const d = new T.Mesh(rounded(3.1, 0.55, 0.05, 0.06), P.pearl); d.rotation.x = Math.PI/2; d.position.set(x, TOP-0.65, 1.27); W.add(d);
        const k = new T.Mesh(new T.SphereGeometry(0.08,20,14), P.roseGold); k.position.set(x, TOP-0.65, 1.33); W.add(k);
      });
      const legGeo = lathe([[0,0],[0.16,0],[0.2,-0.2],[0.14,-0.9],[0.09,-1.6],[0.12,-1.7],[0,-1.72]],32);
      [[-3.1,1.05],[3.1,1.05],[-3.1,-1.05],[3.1,-1.05]].forEach(([x,z]) => { const l = new T.Mesh(legGeo, P.pearl); l.position.set(x, TOP-1.02, z); W.add(l); });
      // Let long shadows dissipate on the floor before they reach the canvas edge.
      const shadows = new T.ShadowMaterial({opacity:0.12});
      shadows.onBeforeCompile = shader => {
        const varying = "varying vec2 floorPoint;\n";
        shader.vertexShader = varying + shader.vertexShader.replace("#include <begin_vertex>",
          "#include <begin_vertex>\n floorPoint = position.xy - vec2(0.2, 0.0);");
        shader.fragmentShader = varying + shader.fragmentShader.replace("#include <tonemapping_fragment>",
          "gl_FragColor.a *= 1.0 - smoothstep(5.7, 6.55, length(floorPoint));\n#include <tonemapping_fragment>");
      };
      const floor = new T.Mesh(new T.PlaneGeometry(30,30), shadows);
      floor.rotation.x = -Math.PI/2;
      floor.position.y = TOP-2.74;
      floor.receiveShadow = true;
      scene.add(floor);

      // arched mirror with a rose gold frame and a ring of bulbs
      const arch = (w, h) => { const s = new T.Shape(), r = w/2; s.moveTo(-r,0); s.lineTo(r,0); s.lineTo(r,h-r); s.absarc(0,h-r,r,0,Math.PI,false); s.lineTo(-r,0); return s; };
      const mirror = new T.Group(); mirror.position.set(0, TOP, -0.95); W.add(mirror);
      const outer = arch(2.7,3.7), inner = arch(2.3,3.5);
      const frameShape = outer; frameShape.holes.push(new T.Path(inner.getPoints(64).map(p => new T.Vector2(p.x, p.y + 0.1))));
      const frame = new T.Mesh(new T.ExtrudeGeometry(frameShape, {depth:0.16, bevelEnabled:true, bevelThickness:0.04, bevelSize:0.04, bevelSegments:4, curveSegments:48}), P.roseGold);
      mirror.add(frame);
      const gc = textureCanvas(256, 384);
      const gx = gc.getContext("2d"); const gg = gx.createLinearGradient(0,0,256,384);
      gg.addColorStop(0,"#fdf6f2"); gg.addColorStop(0.42,"#f1dfd9"); gg.addColorStop(0.48,"#fffaf7"); gg.addColorStop(0.55,"#ecd6cf"); gg.addColorStop(1,"#dcc0b6");
      gx.fillStyle = gg; gx.fillRect(0,0,256,384);
      const gt = new T.CanvasTexture(gc); gt.encoding = T.sRGBEncoding;
      const glassGeo = new T.ShapeGeometry(arch(2.3,3.5), 48);
      glassGeo.computeBoundingBox(); const bb = glassGeo.boundingBox, uv = glassGeo.attributes.uv, pos = glassGeo.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i)-bb.min.x)/(bb.max.x-bb.min.x), (pos.getY(i)-bb.min.y)/(bb.max.y-bb.min.y));
      const glassM = new T.Mesh(glassGeo, new T.MeshPhysicalMaterial({map:gt, color:0xcdb5ad, roughness:0.08, clearcoat:1})); glassM.position.set(0,0.1,0.1); mirror.add(glassM);
      const bulbs = [];
      const bulbPath = arch(3.0,4.0).getSpacedPoints(24).slice(0,-1).filter(p => p.y > 0.25);
      bulbPath.forEach((p,i) => { const b = new T.Mesh(new T.SphereGeometry(0.085,20,14), P.bulb.clone()); b.position.set(p.x, p.y, 0.14); b.userData.i = i; mirror.add(b); bulbs.push(b); });
      const glow = new T.PointLight(0xffd9c2, 0.35, 9); glow.position.set(0, 2.2, 1.2); mirror.add(glow);

      // skincare: rose gold tray with dropper bottle and cream jar
      const coral = new T.MeshPhysicalMaterial({color:0xb6262b, roughness:0.34, clearcoat:0.45});
      const petalRed = new T.MeshStandardMaterial({color:0xdb3933, roughness:0.65});
      const porcelain = new T.MeshStandardMaterial({color:0xffe8cf, roughness:0.68});
      // Partial wraps follow the bottles' curved faces, leaving the glass visible.
      function bottleLabel(parent, radius, y, height) {
        const arc = 1.78;
        const stripe = (offset, thickness, material, width) => {
          const panel = new T.CylinderGeometry(radius,radius,thickness,28,1,true,-width/2,width);
          const mesh = new T.Mesh(panel,material);
          mesh.position.y = y + offset;
          mesh.renderOrder = 3;
          parent.add(mesh);
        };
        stripe(0, height, porcelain, arc);
        stripe(-height*0.55, height*0.1, coral, arc);
      }
      const sk = new T.Group(); sk.position.set(-2.35, TOP, 0.35); W.add(sk);
      sk.scale.setScalar(0.79);
      const tray = new T.Mesh(new T.CylinderGeometry(0.95,0.95,0.05,64), P.roseGold); tray.position.y = 0.025; sk.add(tray);
      const trayRim = new T.Mesh(new T.TorusGeometry(0.95,0.03,10,64), P.roseGold); trayRim.rotation.x = Math.PI/2; trayRim.position.y = 0.07; sk.add(trayRim);
      const db = dropperBottle(); db.scale.setScalar(0.34); db.position.set(-0.32, 0.6, -0.1); sk.add(db);
      bottleLabel(db,1.086,-0.36,0.95);
      const jar = new T.Group(); jar.position.set(0.4, 0.05, 0.25); sk.add(jar);
      jar.add(new T.Mesh(lathe([[0,0],[0.42,0],[0.46,0.05],[0.46,0.38],[0.42,0.42],[0,0.42]],48), P.peach));
      const cream = new T.Mesh(new T.SphereGeometry(0.36,32,16,0,Math.PI*2,0,Math.PI/2), new T.MeshStandardMaterial({color:0xfffaf4, roughness:0.35})); cream.scale.y = 0.35; cream.position.y = 0.4; jar.add(cream);
      const lid = new T.Mesh(lathe([[0,-0.075],[0.464,-0.075],[0.48,-0.058],[0.48,0.05],[0.46,0.075],[0,0.075]],48), coral);
      lid.position.y = 0.5;
      jar.add(lid);
      const lidTrim = new T.Mesh(new T.CylinderGeometry(0.481,0.481,0.023,48), P.roseGold);
      lidTrim.position.y = -0.05;
      lid.add(lidTrim);

      // hair: comb, hair oil and a satin scrunchie
      const hr = new T.Group(); hr.position.set(0.95, TOP, 0.8); W.add(hr);
      hr.scale.setScalar(0.82);
      const comb = new T.Group(); comb.position.set(-0.3,0.07,0.15); comb.rotation.y = -0.3; hr.add(comb);
      const spine = new T.Mesh(new T.BoxGeometry(1.3,0.12,0.2), P.mint); spine.position.z = -0.22; comb.add(spine);
      for (let i = 0; i < 14; i++) { const tooth = new T.Mesh(new T.BoxGeometry(0.04,0.1,0.38), P.mint); tooth.position.set(-0.59 + i*0.09,0,0.05); comb.add(tooth); }
      const oil = new T.Group(); oil.position.set(0.55,0,-0.55); hr.add(oil);
      const oilGlass = new T.Mesh(lathe([[0,0],[0.28,0],[0.3,0.05],[0.3,0.85],[0.16,1.0],[0.11,1.08],[0,1.08]],40), M.glass()); oilGlass.renderOrder = 2;
      const oilIn = new T.Mesh(lathe([[0,0.04],[0.26,0.04],[0.26,0.66],[0,0.66]],40), new T.MeshStandardMaterial({color:0xe8b07a, roughness:0.2, transparent:true, opacity:0.85}));
      const oilCap = new T.Mesh(new T.CylinderGeometry(0.14,0.14,0.28,32), P.roseGold); oilCap.position.y = 1.22;
      oil.add(oilIn, oilGlass, oilCap);
      bottleLabel(oil,0.304,0.44,0.31);
      const scrunch = new T.Group(); scrunch.position.set(-0.55,0.09,-0.55); hr.add(scrunch);
      const sTorus = new T.Mesh(new T.TorusGeometry(0.3,0.1,16,40), P.lavender); sTorus.rotation.x = Math.PI/2; scrunch.add(sTorus);
      for (let i = 0; i < 10; i++) { const a = i/10*Math.PI*2; const puff = new T.Mesh(new T.SphereGeometry(0.11,14,10), P.lavender); puff.position.set(Math.cos(a)*0.3, 0, Math.sin(a)*0.3); scrunch.add(puff); }

      // body: blush pump bottle
      const bd = new T.Group(); bd.position.set(2.64, TOP, -0.1); W.add(bd);
      bd.scale.set(0.61,0.70,0.61);
      bd.rotation.y = -0.22;
      bd.add(new T.Mesh(lathe([[0,0],[0.44,0],[0.50,0.03],[0.52,0.09],[0.52,1.54],[0.49,1.68],[0.41,1.79],[0.29,1.85],[0.2,1.88],[0,1.88]],48), petalRed));
      bottleLabel(bd,0.525,0.92,0.69);
      const band = new T.Mesh(new T.CylinderGeometry(0.523,0.523,0.032,48,1,true), P.roseGold); band.position.y = 0.28; bd.add(band);
      const neck = new T.Mesh(new T.CylinderGeometry(0.2,0.22,0.16,32), P.roseGold); neck.position.y = 1.94; bd.add(neck);
      const pump = new T.Group(); pump.position.y = 1.88; bd.add(pump);
      const stem = new T.Mesh(new T.CylinderGeometry(0.06,0.06,0.42,16), P.roseGold); stem.position.y = 0.28; pump.add(stem);
      const head = new T.Mesh(rounded(0.36,0.28,0.14,0.11), P.roseGold); head.position.y = 0.52; pump.add(head);
      const spout = new T.Mesh(new T.CylinderGeometry(0.045,0.045,0.42,12), P.roseGold); spout.rotation.z = Math.PI/2; spout.position.set(0.32,0.54,0); pump.add(spout);
      const lotion = new T.Mesh(new T.SphereGeometry(0.08,20,14), new T.MeshStandardMaterial({color:0xfffaf4, roughness:0.3})); lotion.position.set(0.55,0.5,0); pump.add(lotion);

      // self-care: bud vase with a peony
      const fl = new T.Group(); fl.position.set(1.82, TOP, -0.7); fl.scale.setScalar(1.08); W.add(fl);
      fl.add(new T.Mesh(lathe([[0,0],[0.22,0],[0.3,0.25],[0.2,0.6],[0.1,0.75],[0.12,0.85],[0,0.85]],40), new T.MeshPhysicalMaterial({color:0x64bfad, roughness:0.1, transparent:true, opacity:0.65, clearcoat:1})));
      const stemF = new T.Mesh(new T.CylinderGeometry(0.025,0.025,0.9,8), P.leaf); stemF.position.y = 1.15; fl.add(stemF);
      const leafM = new T.Mesh(new T.SphereGeometry(0.16,12,8), P.leaf); leafM.scale.set(1,0.25,0.5); leafM.position.set(0.15,1.1,0); leafM.rotation.z = 0.5; fl.add(leafM);
      const bloom = new T.Group(); bloom.position.y = 1.62; fl.add(bloom);
      const petals = [];
      for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 7 - ring; i++) {
        const a = i/(7-ring)*Math.PI*2 + ring*0.4, r = 0.26 - ring*0.08;
        const pt = new T.Mesh(new T.SphereGeometry(0.17 - ring*0.03,16,12), ring===0 ? P.satin : petalRed);
        pt.scale.set(1,0.75,0.55); pt.position.set(Math.cos(a)*r, ring*0.07, Math.sin(a)*r); pt.lookAt(0, ring*0.07 + 0.5, 0);
        pt.userData.base = pt.position.clone(); bloom.add(pt); petals.push(pt);
      }

      const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
      // makeup: compact, lipstick and a brush cup
      const mk = new T.Group(); mk.position.set(-0.95, TOP, 0.75); W.add(mk);
      mk.scale.setScalar(0.86);
      const compact = new T.Group(); compact.position.set(0.15,0,0.15); mk.add(compact);
      compact.add(at(new T.Mesh(new T.CylinderGeometry(0.32,0.32,0.07,40), P.roseGold), 0,0.035,0));
      const powder = new T.Mesh(new T.CylinderGeometry(0.26,0.26,0.02,40), new T.MeshStandardMaterial({color:0xe0b29f, roughness:0.8})); powder.position.y = 0.075; compact.add(powder);
      const hinge = new T.Group(); hinge.position.set(0,0.075,-0.32); compact.add(hinge);
      const cLid = new T.Mesh(new T.CylinderGeometry(0.32,0.32,0.05,40), P.lavender); cLid.position.set(0,0.025,0.32); hinge.add(cLid);
      const cMir = new T.Mesh(new T.CircleGeometry(0.26,40), new T.MeshPhysicalMaterial({color:0xe9dcd6, roughness:0.05, metalness:0.6})); cMir.rotation.x = Math.PI/2; cMir.position.set(0,-0.002,0.32); hinge.add(cMir);
      const lip = new T.Group(); lip.position.set(-0.45,0,0.25); mk.add(lip);
      lip.add(at(new T.Mesh(new T.CylinderGeometry(0.1,0.1,0.36,24), coral), 0,0.18,0));
      const bullet = new T.Group(); bullet.position.y = 0.3; lip.add(bullet);
      bullet.add(at(new T.Mesh(new T.CylinderGeometry(0.075,0.075,0.2,20), P.roseGold), 0,0.06,0));
      const lipstick = new T.CylinderGeometry(0.061,0.068,0.2,20);
      const tipPositions = lipstick.attributes.position;
      for (let i=0; i<tipPositions.count; i++) {
        if (tipPositions.getY(i)>0) tipPositions.setY(i,0.1 + tipPositions.getX(i)*0.65);
      }
      lipstick.computeVertexNormals();
      bullet.add(at(new T.Mesh(lipstick,coral),0,0.24,0));
      const cup = new T.Group(); cup.position.set(-0.25,0,-0.45); mk.add(cup);
      cup.add(new T.Mesh(lathe([[0,0],[0.22,0],[0.24,0.5],[0.21,0.52],[0,0.52]],32), P.powderBlue));
      const brushes = [[-0.07,0.05,0.18,0xc98a80],[0.08,0,-0.12,0x2e2a27],[0,-0.08,0.02,0xe2a98f]].map(([x,z,tilt,c]) => {
        const b = new T.Group(); b.position.set(x,0.2,z); b.rotation.z = tilt; cup.add(b);
        b.add(at(new T.Mesh(new T.CylinderGeometry(0.025,0.035,0.7,12), new T.MeshStandardMaterial({color:c, roughness:0.4})), 0,0.35,0));
        b.add(at(new T.Mesh(new T.CylinderGeometry(0.04,0.03,0.12,12), P.roseGold), 0,0.76,0));
        const tip = new T.Mesh(new T.SphereGeometry(0.07,14,10), new T.MeshStandardMaterial({color:0xf0dcd2, roughness:0.9})); tip.scale.y = 1.6; tip.position.y = 0.9; b.add(tip);
        return b;
      });

      // Side-hung wardrobe. Each hook stays aligned with the rail while its hanger turns.
      const FLOOR = TOP - 2.74;
      const rack = new T.Group(); rack.position.set(5.0, FLOOR, -0.3); W.add(rack);
      const rod = len => new T.Mesh(new T.CylinderGeometry(0.045,0.045,len,16), P.roseGold);
      [-1.25,1.25].forEach(x => {
        const up = rod(4.4); up.position.set(x,2.2,0); rack.add(up);
        const foot = rod(1.0); foot.rotation.x = Math.PI/2; foot.position.set(x,0.05,0); rack.add(foot);
        rack.add(at(new T.Mesh(new T.SphereGeometry(0.07,14,10), P.roseGold), x,4.35,0));
      });
      const bar = rod(2.6); bar.rotation.z = Math.PI/2; bar.position.y = 4.35; rack.add(bar);
      const dresses = [], hangX = [-0.92,-0.46,0,0.46,0.92];
      const cloth = color => new T.MeshStandardMaterial({color, roughness:0.78, side:T.DoubleSide});
      const hookPath = new T.CatmullRomCurve3([
        [0,-0.22,0], [0,-0.12,0], [0,-0.04,0.085], [0,0.05,0.07],
        [0,0.084,0], [0,0.05,-0.07], [0,-0.015,-0.085]
      ].map(point => new T.Vector3(...point)));
      const hookGeo = new T.TubeGeometry(hookPath,20,0.016,8,false);
      const hangerWood = cloth(0x935d44);
      const shoulders = new T.Shape();
      shoulders.moveTo(-0.56,-0.45);
      shoulders.quadraticCurveTo(-0.55,-0.37,-0.15,-0.23);
      shoulders.quadraticCurveTo(0,-0.15,0.15,-0.23);
      shoulders.quadraticCurveTo(0.55,-0.37,0.56,-0.45);
      shoulders.lineTo(0.53,-0.48);
      shoulders.quadraticCurveTo(0,-0.13,-0.53,-0.48);
      shoulders.closePath();
      const hangerGeo = new T.ExtrudeGeometry(shoulders, {
        depth:0.045, bevelSize:0.01, bevelThickness:0.01, bevelSegments:2, curveSegments:8
      });
      hangerGeo.translate(0,0,-0.0225);
      function hanger(angle, clips = false){
        const pivot = at(new T.Group(), hangX[dresses.length],4.35,0);
        rack.add(pivot);
        dresses.push(pivot);
        pivot.add(new T.Mesh(hookGeo, P.roseGold));
        const outfit = new T.Group();
        outfit.rotation.y = angle;
        pivot.add(outfit);
        outfit.add(new T.Mesh(hangerGeo, hangerWood));
        outfit.add(at(new T.Mesh(new T.BoxGeometry(1.07,0.036,0.038), hangerWood), 0,-0.46,0));
        if (clips) {
          for (const x of [-0.33,0.33]) {
            outfit.add(at(new T.Mesh(new T.BoxGeometry(0.08,0.17,0.14), P.roseGold), x,-0.51,0));
          }
        }
        return outfit;
      }

      // Elliptical fabric sections taper at the waist and fan into scalloped folds.
      // Rows specify distance below the hook, half-width, half-depth and pleat depth.
      function drape(material, rows, pleats = 8){
        const vertices = [], triangles = [];
        const segments = 48;
        rows.forEach(([drop,width,depth,fold = 0], row) => {
          for (let i = 0; i < segments; i++) {
            const angle = 2*Math.PI*i/segments;
            const wave = Math.sin(angle*pleats + drop*0.26);
            vertices.push(
              Math.sin(angle)*(width + fold*wave),
              -drop + fold*wave*0.45,
              Math.cos(angle)*(depth + fold*wave)
            );
            if (row === 0) continue;
            const a = row*segments+i, b = row*segments+(i+1)%segments;
            triangles.push(a,b,b-segments, a,b-segments,a-segments);
          }
        });
        const geometry = new T.BufferGeometry();
        geometry.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
        geometry.setIndex(triangles);
        geometry.computeVertexNormals();
        return new T.Mesh(geometry,material);
      }

      // Rose slip dress, a fitted waist with a narrow belt, and a full skirt.
      const slip = hanger(1.08);
      const silk = cloth(0xab465f);
      for (const x of [-0.31,0.31]) {
        slip.add(at(new T.Mesh(new T.BoxGeometry(0.045,0.3,0.052), silk), x,-0.47,0));
      }
      slip.add(drape(silk,[
        [0.57,0.36,0.04],[0.69,0.43,0.12],[1.12,0.32,0.085],
        [1.36,0.41,0.12,0.014],[2.5,0.6,0.16,0.044],[3.28,0.73,0.19,0.06]
      ]));
      slip.add(drape(P.roseGold,[[1.07,0.348,0.1],[1.16,0.345,0.1]]));

      // Cocoa jacket with long sleeves and turned-back lapels.
      const jacket = hanger(1.17);
      const cocoa = cloth(0xb36845);
      jacket.add(drape(cocoa,[[0.28,0.15,0.07],[0.44,0.55,0.11],[0.75,0.48,0.14],[1.49,0.5,0.14,0.012]]));
      for (const side of [-1,1]) {
        const sleeve = drape(cocoa,[[0,0.075,0.055],[0.09,0.152,0.105],[0.81,0.13,0.109],[1.14,0.115,0.08]]);
        sleeve.rotation.z = side*0.1;
        jacket.add(at(sleeve,side*0.49,-0.415,0));
        const lapel = new T.Mesh(new T.BoxGeometry(0.12,0.68,0.045), M.taupe);
        lapel.rotation.z = -side*0.34;
        jacket.add(at(lapel,side*0.14,-0.61,0.136));
      }

      const skirt = hanger(1.18,true);
      skirt.add(drape(cloth(0x408664),[
        [0.52,0.4,0.052],[0.66,0.42,0.07],[0.86,0.48,0.1,0.024],
        [1.65,0.61,0.14,0.055],[2.53,0.77,0.18,0.068]
      ],12));

      // A pearl blouse with gathered sleeves and a fluted hem.
      const blouse = hanger(1.1);
      const cotton = cloth(0xf1ddc3);
      blouse.add(drape(cotton,[
        [0.28,0.18,0.07],[0.46,0.48,0.104],[0.82,0.46,0.125],
        [1.16,0.35,0.09],[1.34,0.47,0.126,0.04]
      ]));
      for (const side of [-1,1]) {
        const puff = drape(cotton,[[0,0.075,0.05],[0.1,0.18,0.125],[0.32,0.19,0.136,0.02],[0.45,0.12,0.09]]);
        puff.rotation.z = side*0.24;
        blouse.add(at(puff,side*0.44,-0.39,0));
      }
      const trousers = hanger(1.02,true);
      const denim = cloth(0x365e9e);
      trousers.add(drape(denim,[[0.52,0.395,0.05],[0.68,0.405,0.08],[0.96,0.455,0.12]]));
      for (const side of [-1,1]) {
        const leg = drape(denim,[[0,0.22,0.115],[0.66,0.2,0.101,0.008],[2.07,0.237,0.13,0.018]],4);
        leg.rotation.z = side*0.037;
        trousers.add(at(leg,side*0.218,-0.88,0));
      }
      // stacked hat box at the rack's foot
      const box1 = new T.Mesh(new T.CylinderGeometry(0.5,0.5,0.55,40), P.lavender); box1.position.set(0.3,0.28,0.4); rack.add(box1);
      const box1Lid = new T.Mesh(new T.CylinderGeometry(0.53,0.53,0.1,40), P.pearl); box1Lid.position.set(0.3,0.6,0.4); rack.add(box1Lid);

      // lifestyle: a pair of blush dumbbells and a rolled yoga mat on the floor
      const gym = new T.Group(); gym.position.set(-4.5, FLOOR, 1.2); W.add(gym);
      const dumbbell = () => {
        const d = new T.Group();
        const handle = new T.Mesh(new T.CylinderGeometry(0.06,0.06,0.7,16), P.pearl); handle.rotation.z = Math.PI/2; d.add(handle);
        [-0.38,0.38].forEach(x => { const wgt = new T.Mesh(new T.CylinderGeometry(0.2,0.2,0.22,6), P.lavender); wgt.rotation.z = Math.PI/2; wgt.position.x = x; d.add(wgt); });
        return d;
      };
      const dbA = dumbbell(); dbA.position.set(0,0.2,0); gym.add(dbA);
      const dbB = dumbbell(); dbB.position.set(0.1,0.2,0.6); dbB.rotation.y = 0.4; gym.add(dbB);
      const mat = new T.Mesh(new T.CylinderGeometry(0.28,0.28,1.8,32), P.powderBlue); mat.rotation.z = Math.PI/2; mat.rotation.y = -0.5; mat.position.set(0.6,0.28,-0.8); gym.add(mat);

      // Tripod behind the weights. The braces join the sliding collar to each leg.
      const tripod = at(new T.Group(), -4.96, FLOOR, -0.87);
      W.add(tripod);
      const graphite = new T.MeshStandardMaterial({color:0x191417, metalness:0.45, roughness:0.42});
      const champagne = new T.MeshStandardMaterial({color:0xccaa87, metalness:0.83, roughness:0.32});
      const cameraLeather = new T.MeshStandardMaterial({color:0x934546, roughness:0.66});
      const lensGlass = new T.MeshPhysicalMaterial({color:0x040918, metalness:0.38, roughness:0.08, clearcoat:1});
      function cameraCylinder(parent, material, radius, height, x, y, z) {
        const part = new T.Mesh(new T.CylinderGeometry(radius,radius,height,32), material);
        parent.add(at(part,x,y,z));
        return part;
      }
      cameraCylinder(tripod, champagne, 0.06, 1.88, 0, 2.74, 0);
      cameraCylinder(tripod, graphite, 0.16, 0.23, 0, 3.02, 0);
      cameraCylinder(tripod, graphite, 0.106, 0.15, 0, 1.86, 0);
      for (let legIndex = 0; legIndex < 3; legIndex++) {
        const leg = new T.Group();
        leg.rotation.y = Math.PI * 2 * legIndex / 3 - 0.64;
        tripod.add(leg);
        const shaft = at(new T.Group(), 0, 3.02, 0.075);
        shaft.rotation.x = -0.304;
        leg.add(shaft);
        cameraCylinder(shaft, graphite, 0.059, 1.54, 0, -0.77, 0);
        cameraCylinder(shaft, champagne, 0.043, 1.53, 0, -2.30, 0);
        cameraCylinder(shaft, graphite, 0.074, 0.16, 0, -1.55, 0);
        cameraCylinder(shaft, graphite, 0.068, 0.13, 0, -3.09, 0);
        const brace = cameraCylinder(leg, champagne, 0.024, 0.59, 0, 1.7, 0.25);
        brace.rotation.x = -1.02;
      }
      tripod.add(at(new T.Mesh(new T.SphereGeometry(0.145,20,12),graphite),0,3.62,0));
      const cameraHead = at(new T.Group(),0,3.72,0);
      cameraHead.rotation.y = 0.65;
      tripod.add(cameraHead);
      cameraHead.add(at(new T.Mesh(rounded(0.51,0.36,0.09,0.04),graphite),0,0,0));
      cameraHead.add(at(new T.Mesh(rounded(1.17,0.44,0.68,0.08),champagne),0,0.39,0));
      cameraHead.add(at(new T.Mesh(rounded(1.18,0.46,0.46,0.08),cameraLeather),0,0.35,0));
      cameraHead.add(at(new T.Mesh(rounded(0.25,0.23,0.52,0.09),graphite),-0.45,0.36,0.19));
      cameraHead.add(at(new T.Mesh(rounded(0.36,0.39,0.16,0.045),graphite),0.045,0.79,0));
      cameraHead.add(at(new T.Mesh(new T.BoxGeometry(0.78,0.42,0.04),lensGlass),-0.05,0.35,-0.24));
      cameraCylinder(cameraHead, graphite, 0.1, 0.08, 0.41, 0.77, 0);
      const shutter = cameraCylinder(cameraHead, P.rose, 0.078, 0.075, -0.43, 0.755, 0.09);
      const lens = at(new T.Group(),0.045,0.38,0.22);
      lens.rotation.x = Math.PI/2;
      cameraHead.add(lens);
      cameraCylinder(lens, graphite, 0.315, 0.19, 0, 0.085, 0);
      cameraCylinder(lens, champagne, 0.321, 0.034, 0, 0.145, 0);
      const focusRing = cameraCylinder(lens, graphite, 0.278, 0.23, 0, 0.245, 0);
      cameraCylinder(focusRing, champagne, 0.254, 0.02, 0, 0.116, 0);
      cameraCylinder(focusRing, lensGlass, 0.231, 0.032, 0, 0.128, 0);
      cameraCylinder(focusRing, graphite, 0.118, 0.012, 0, 0.146, 0);
      cameraCylinder(focusRing, P.pearlBead, 0.036, 0.01, -0.09, 0.155, -0.1);

      // Footwear profiles run from the heel to the toe along local X.
      const leather = new T.MeshPhysicalMaterial({
        color:0x801527, roughness:0.23, clearcoat:0.85, clearcoatRoughness:0.16, side:T.DoubleSide
      });
      const shoeFabric = color => new T.MeshStandardMaterial({color, roughness:0.74, side:T.DoubleSide});
      const outsole = shoeFabric(0x371915);
      const lining = shoeFabric(0xc78f69);
      const canvas = shoeFabric(0xf4e9d4);
      const suede = shoeFabric(0x346651);
      const gum = shoeFabric(0x965432);
      const collar = shoeFabric(0x201b1b);
      const lace = shoeFabric(0xfff7ea);

      // Join matching points on successive cross-sections to form curved panels.
      function shoePanel(rows, material) {
        const width = rows[0].length;
        const vertices = [];
        const indices = [];
        rows.forEach((row, i) => {
          row.forEach(([x,y,z], j) => {
            vertices.push(x,y,z);
            if (i === 0 || j === 0) return;
            const n = i * width + j;
            indices.push(n-width-1, n-width, n, n-width-1, n, n-1);
          });
        });
        const geometry = new T.BufferGeometry();
        geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        return new T.Mesh(geometry, material);
      }

      function piping(points, radius, material) {
        const curve = new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)));
        return new T.Mesh(new T.TubeGeometry(curve, Math.max(10, points.length * 3), radius, 6), material);
      }

      // Each section specifies X, half-width, arch elevation, upper height and opening.
      function shoeBody(sections, thickness, bottom, upper, inside) {
        const shoe = new T.Group();
        const sole = sections.map(([x,w,y]) => [
          [x,y,-w*0.92], [x,y+thickness*0.18,-w], [x,y+thickness,w*-0.98],
          [x,y+thickness,w*0.98], [x,y+thickness*0.18,w], [x,y,w*0.92], [x,y,-w*0.92]
        ]);
        shoe.add(shoePanel(sole,bottom));
        const bed = sections.map(([x,w,y]) => [[x,y+thickness+0.002,-w*0.93],[x,y+thickness+0.002,w*0.93]]);
        shoe.add(shoePanel(bed,inside));
        for (const side of [-1,1]) {
          const shell = sections.map(([x,w,y,h,opening]) => {
            const base = y + thickness;
            const edge = side * w;
            const rim = side * opening;
            return [
              [x,base-0.006,edge*0.96], [x,base+h*0.36,edge],
              [x,base+h*0.75,edge*0.94], [x,base+h*0.97,(edge+rim)*0.5],
              [x,base+h,rim]
            ];
          });
          shoe.add(shoePanel(shell,upper));
          const cut = sections.filter(([, , , ,opening]) => opening > 0);
          shoe.add(shoePanel(cut.map(([x,w,y,h,opening]) => [
            [x,y+thickness+h,side*opening], [x,y+thickness,side*w*0.91]
          ]),inside));
          const edge = cut.map(([x,w,y,h,opening]) => [x,y+thickness+h,side*opening]);
          shoe.add(piping(edge,0.009,upper));
        }
        return shoe;
      }

      // A tapered almond toe, low scooped sides and a sculpted patent counter.
      const pumpShoe = shoeBody([
        [-0.46,0,0.34,0.19,0], [-0.45,0.06,0.34,0.19,0.008],
        [-0.41,0.107,0.34,0.18,0.079], [-0.34,0.125,0.34,0.15,0.103],
        [-0.27,0.121,0.329,0.105,0.105], [-0.2,0.113,0.3,0.067,0.098],
        [-0.12,0.108,0.24,0.05,0.094], [0,0.116,0.13,0.05,0.099],
        [0.10,0.14,0.045,0.072,0.109], [0.16,0.152,0.013,0.10,0.096],
        [0.22,0.156,0,0.126,0.062], [0.25,0.153,0,0.129,0.004],
        [0.32,0.135,0,0.118,0], [0.42,0.09,0.008,0.085,0],
        [0.515,0.034,0.026,0.036,0], [0.545,0,0.036,0,0]
      ],0.029,outsole,leather,lining);
      const heelStem = new T.Mesh(lathe([
        [0.016,0.018],[0.017,0.10],[0.021,0.21],[0.034,0.27],
        [0.067,0.315],[0.102,0.34],[0.10,0.35]
      ],24),leather);
      heelStem.position.x = -0.35;
      pumpShoe.add(heelStem);
      pumpShoe.add(at(new T.Mesh(new T.CylinderGeometry(0.018,0.02,0.028,16),P.roseGold),-0.35,0.014,0));
      // Gold bar across the vamp.
      pumpShoe.add(piping([[0.29,0.121,-0.102],[0.29,0.159,0],[0.29,0.121,0.102]],0.011,P.roseGold));

      const trainer = shoeBody([
        [-0.53,0,0.018,0.29,0], [-0.52,0.083,0.01,0.289,0.008],
        [-0.47,0.151,0,0.285,0.093], [-0.39,0.177,0,0.26,0.134],
        [-0.28,0.178,0,0.223,0.141], [-0.18,0.17,0,0.22,0.097],
        [-0.13,0.168,0,0.278,0.008], [-0.08,0.17,0,0.28,0],
        [0.02,0.181,0,0.238,0], [0.15,0.202,0,0.18,0],
        [0.26,0.21,0,0.151,0], [0.4,0.191,0.006,0.132,0],
        [0.49,0.137,0.022,0.102,0], [0.54,0.079,0.033,0.078,0],
        [0.555,0,0.046,0.055,0]
      ],0.09,canvas,suede,collar);
      // Low-top trainers with contrasting soles, heel tabs, side panels and laces.
      for (const side of [-1,1]) {
        trainer.add(piping([
          [-0.53,0.04,0],[-0.46,0.025,side*0.155],[-0.27,0.02,side*0.177],
          [0,0.02,side*0.18],[0.26,0.02,side*0.21],[0.46,0.037,side*0.16],[0.55,0.065,0]
        ],0.015,gum));
        trainer.add(shoePanel([
          [[-0.42,0.12,side*0.179],[-0.43,0.28,side*0.163]],
          [[-0.22,0.115,side*0.181],[-0.28,0.245,side*0.179]],
          [[-0.09,0.107,side*0.177],[-0.19,0.217,side*0.177]],
          [[0.16,0.103,side*0.207],[0.075,0.135,side*0.197]]
        ],canvas));
      }
      trainer.add(at(new T.Mesh(rounded(0.06,0.105,0.18,0.025),gum),-0.515,0.315,0));
      for (let i=0; i<5; i++) {
        const x = -0.064 + i*0.065;
        const y = 0.378 - (x+0.064)*0.44;
        trainer.add(piping([[x,y-0.043,-0.125],[x+0.012,y,0],[x,y-0.043,0.125]],0.013,lace));
      }

      function pairOfShoes(model, x, z, spacing, angle) {
        const pair = new T.Group();
        pair.position.set(x,FLOOR,z);
        pair.rotation.y = angle;
        for (const side of [-1,1]) {
          const shoe = model.clone();
          shoe.position.set(side*0.075,0,side*spacing/2);
          shoe.rotation.y = -side*0.085;
          pair.add(shoe);
        }
        W.add(pair);
        return pair;
      }
      const heels = pairOfShoes(pumpShoe,2.8,2.55,0.47,-0.44);
      const trainers = pairOfShoes(trainer,4.0,1.65,0.54,-0.85);

      // backless vanity stool: a tufted blush pouf on rose gold legs
      const stool = new T.Group(); stool.position.set(-0.4, FLOOR, 2.3); W.add(stool);
      const seat = new T.Mesh(lathe([[0,0],[0.62,0],[0.7,0.08],[0.72,0.3],[0.66,0.42],[0.4,0.47],[0,0.48]],48), P.blush); seat.position.y = 1.0; stool.add(seat);
      for (let k = 0; k < 6; k++) { const a = k/6*Math.PI*2; const btn = new T.Mesh(new T.SphereGeometry(0.035,10,8), P.roseGold); btn.position.set(Math.cos(a)*0.34, 1.47, Math.sin(a)*0.34); stool.add(btn); }
      const midBtn = new T.Mesh(new T.SphereGeometry(0.035,10,8), P.roseGold); midBtn.position.y = 1.485; stool.add(midBtn);
      const sRing = new T.Mesh(new T.TorusGeometry(0.6,0.03,10,48), P.roseGold); sRing.rotation.x = Math.PI/2; sRing.position.y = 0.98; stool.add(sRing);
      for (let k = 0; k < 4; k++) { const a = k/4*Math.PI*2 + Math.PI/4; const lg = new T.Mesh(new T.CylinderGeometry(0.04,0.03,1.0,12), P.roseGold); lg.position.set(Math.cos(a)*0.42,0.5,Math.sin(a)*0.42); lg.rotation.set(Math.sin(a)*0.12,0,-Math.cos(a)*0.12); stool.add(lg); }

      // pearls along the front of the table
      [0.0,0.14,0.28,0.42,0.56,0.7].forEach((x,k) => {
        const pb = new T.Mesh(new T.SphereGeometry(0.06,16,12), P.pearlBead); pb.position.set(x-0.6, TOP+0.06, 1.25 - Math.sin(k/5*Math.PI)*0.08); W.add(pb);
      });

      shade(W); glassM.castShadow = false;
      // keep blush and pearl from washing out: soft materials take less of the studio light
      W.traverse(m => { if (m.isMesh && m.material && m.material.metalness < 0.5) m.material.envMapIntensity = 0.3; });
      renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
      bulbs.forEach(b => { b.castShadow = false; });

      const items = [
        {key:"Skincare", g:sk}, {key:"Beauty", g:mk}, {key:"Hair care", g:hr},
        {key:"Body care", g:bd}, {key:"Fashion", g:rack}, {key:"Lifestyle", g:gym}, {key:"Self-care", g:fl},
        {key:"Heels", g:heels}, {key:"Stool", g:stool}, {key:"Sneakers", g:trainers},
        {key:"Camera", g:cameraHead}
      ];
      items.forEach((it,i) => { it.base = it.g.position.y; it.g.traverse(m => { m.userData.item = i; }); });

      // interaction: hover lifts, tap plays, drag turns
      const ray = new T.Raycaster(), ndc = new T.Vector2();
      let hover = -1, active = -1, startT = -99, now = 0, lastTouch = -99, yaw = 0, yawTarget = 0, drag = null;
      const pickable = items.map(item => item.g);
      const pick = e => {
        ndc.set(e.x, e.y);
        ray.setFromCamera(ndc, cam);
        const hit = ray.intersectObjects(pickable, true)[0];
        return hit ? hit.object.userData.item : -1;
      };
      const play = i => { active = i; startT = now; lastTouch = now; };
      function pointer(e) {
        if (e.type === "pointerdown") {
          lastTouch = now;
          drag = {x:e.clientX, y0:yaw, moved:false};
        } else if (e.type === "pointermove") {
          if (!drag) { hover = pick(e); return; }
          const dx = e.clientX - drag.x;
          if (Math.abs(dx) > 4) drag.moved = true;
          yawTarget = drag.y0 + dx * .005;
          lastTouch = now;
        } else if (e.type === "pointerup") {
          if (drag && !drag.moved) { const i = pick(e); if (i >= 0) play(i); }
          drag = null;
        } else if (e.type === "pointerleave") hover = -1;
        else if (e.type === "pointercancel") { drag = null; hover = -1; }
      }

      const bump = p => { const x = Math.min(Math.max(p,0),1); return Math.sin(x*Math.PI) ** 2; }; // eases in and out
      const ease = x => x<.5 ? 2*x*x : 1-Math.pow(-2*x+2,2)/2;
      const DUR = 2.8;
      let wasAnimating = false, direction = 1;
      return (t, events, pose, scrolling) => {
        const elapsed = t - now;
        now = t;
        if (pose) {
          yaw = yawTarget = pose.angle;
          direction = pose.direction;
        }
        events.forEach(pointer);
        if (scrolling && !drag) hover = -1;
        if (!reduce && !drag && hover < 0 && t - lastTouch > 4) {
          // No easing delay on automatic motion. Keep easing for manual drags.
          const step = direction * elapsed * Math.PI * 2 / 90;
          yaw += step;
          yawTarget += step;
        }
        yaw += (yawTarget - yaw)*(reduce ? 1 : 1 - Math.pow(.92, elapsed * 60));
        // A longer orbit keeps the near-side tripod and rack feet in frame.
        cam.position.set(0.2 + Math.sin(yaw)*22.5, 2.65, Math.cos(yaw)*22.5);
        cam.lookAt(0.2,-1.94,0);
        const p = reduce ? 1 : Math.min((t - startT)/DUR, 1);
        // Orbiting the camera does not change shadows. Redraw only moving objects' frames.
        if (p < 1 || wasAnimating) renderer.shadowMap.needsUpdate = true;
        wasAnimating = p < 1;
        items.forEach((it,i) => {
          const lift = it.g === cameraHead ? 0 : (i===active ? bump(p)*0.14 : 0) + (i===hover ? 0.1 : 0);
          const delta = it.base + lift - it.g.position.y;
          if (Math.abs(delta) > .0005) renderer.shadowMap.needsUpdate = true;
          it.g.position.y += delta * (reduce ? 1 : 1 - Math.pow(.85, elapsed * 60));
        });
        const q = k => active===k ? p : 0;
        const sp = q(0), mp = q(1), hp = q(2), bp = q(3), rp = q(4), gp = q(5), fp = q(6), lp = q(7), cp = q(8);
        lid.position.y = 0.5 + bump(sp*1.25)*0.45; lid.rotation.y = ease(Math.min(sp*1.25,1))*Math.PI;
        db.userData.top.position.y = bump((sp-0.35)*1.6)*0.9;
        hinge.rotation.x = -bump(mp*1.1)*1.9;
        bullet.position.y = 0.3 + bump((mp-0.2)*1.5)*0.16;
        brushes.forEach((b,i) => { b.rotation.y = bump(mp)*Math.sin(mp*Math.PI*3 + i)*0.6; });
        comb.position.x = -0.3 + Math.sin(hp*Math.PI*2)*0.35*bump(hp); comb.rotation.z = Math.sin(hp*Math.PI*4)*0.12*bump(hp);
        oil.rotation.z = Math.sin(hp*Math.PI*3)*0.08*bump(hp);
        scrunch.rotation.y = hp*Math.PI*2; scrunch.position.y = 0.09 + bump(hp)*0.25;
        pump.position.y = 1.88 - bump((bp-0.15)*2.2)*0.18;
        lotion.scale.setScalar(Math.max(0.0001, bump((bp-0.35)*1.8)));
        dresses.forEach((d,i) => { d.rotation.z = bump(rp)*Math.sin(rp*Math.PI*3 + i)*0.12; d.position.x = hangX[i] + bump(rp)*Math.sin(rp*Math.PI*2 + i)*0.18; });
        heels.children.forEach((shoe,k) => {
          const step = bump((lp - k*0.15)*1.3);
          shoe.position.y = step*0.25;
          shoe.rotation.z = step*0.25;
        });
        trainers.children.forEach((shoe,k) => {
          const hop = bump((q(9) - k*0.2)*1.4);
          shoe.position.y = hop*0.32;
          shoe.rotation.z = -hop*0.18;
        });
        stool.rotation.y = ease(Math.min(Math.max(cp,0),1))*Math.PI*2; seat.position.y = 1.0 - bump(cp)*0.06;
        dbA.position.y = 0.2 + bump(gp*1.2)*1.1; dbA.rotation.x = bump(gp*1.2)*0.5;
        const open = 1 + bump(fp)*0.35;
        petals.forEach(pt => { pt.position.set(pt.userData.base.x*open, pt.userData.base.y, pt.userData.base.z*open); });
        bloom.rotation.y = ease(Math.min(Math.max(fp,0),1))*Math.PI*2;
        const cameraAction = q(10);
        cameraHead.rotation.y = 0.65 - 0.45*bump(cameraAction);
        focusRing.position.y = 0.245 + 0.095*bump(cameraAction);
        shutter.position.y = 0.755 - 0.035*bump((cameraAction-0.36)*3.5);
        return hover >= 0;
      };
    });
}

if (typeof importScripts === "function") {
  importScripts("assets/three.r128.min.js");
  let render;
  self.onmessage = async ({data}) => {
    if (data.surface) {
      data.surface.addEventListener("webglcontextlost", () => self.postMessage({lost:true}));
      render = createVanity(data.surface);
    } else {
      try {
        const draw = await render;
        self.postMessage(draw(data));
      } catch {
        self.postMessage({fallback:true});
      }
    }
  };
}
