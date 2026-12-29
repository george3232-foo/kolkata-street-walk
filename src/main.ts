import './style.css';
import { street } from './engine';
import { Walker, floor } from './walk';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id)! as T;
const canvas = $<HTMLCanvasElement>('scene'),
  panel = $<HTMLDialogElement>('panel'),
  hud = $('hud');
const qa = new URLSearchParams(location.search).has('qa');
const spots: [string, number, number, number, number][] = [
  ['The lane', -0.41, 3.92, 0.085, 0.04],
  ['Textile shops', -1.35, 15.91, 2.12, 0.045],
  ['Rickshaw stand', 1.11, 14.3, -2.43, -0.099],
  ['Under the trees', 0.17, 23.05, 3.11, 0.04],
  ['The bend', 1.59, 30.6, -2.85, 0.012],
  ['Cross street', 0.91, -27.73, -0.026, 0.045],
];
const stored = (k: string, f: string) => {
  try {
    return localStorage.getItem('kolkata.' + k) ?? f;
  } catch {
    return f;
  }
};
const save = (k: string, v: string) => {
  try {
    localStorage.setItem('kolkata.' + k, v);
  } catch {}
};
let audio: AudioContext | undefined,
  unmuted = stored('sound', '0') === '1',
  motion = stored('motion', matchMedia('(prefers-reduced-motion: reduce)').matches ? '0' : '1') === '1',
  quality = stored('detail', 'native');
function audioStart() {
  if (!unmuted || !window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') void audio.resume();
}
function step(tile: number) {
  if (!unmuted || !audio || audio.state !== 'running') return;
  const at = audio.currentTime;
  const noise = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.18), audio.sampleRate);
  let v = 0;
  const q = noise.getChannelData(0);
  for (let i = 0; i < q.length; i++) {
    const t = i / audio.sampleRate;
    v = 0.83 * v + 0.17 * (Math.random() * 2 - 1);
    q[i] = v * (Math.exp(-t * 38) + 0.65 * Math.exp(-Math.abs(t - 0.065) * 53));
  }
  const src = audio.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = (tile ? 1.16 : 0.92) + Math.random() * 0.15;
  const filt = audio.createBiquadFilter();
  filt.frequency.value = tile ? 1300 : 730;
  const gain = audio.createGain();
  gain.gain.value = 0.32;
  src.connect(filt).connect(gain).connect(audio.destination);
  src.start(at);
}
const icon = (id: string, n: string) =>
  $(id)
    .querySelector('use')!
    .setAttribute('href', '#i-' + n);
function sound() {
  icon('mute', unmuted ? 'audio' : 'off');
  $('mute').setAttribute('aria-pressed', String(unmuted));
  $('mute').setAttribute('aria-label', unmuted ? 'Mute footsteps' : 'Turn on footsteps');
  save('sound', unmuted ? '1' : '0');
}
let toast = 0;
function note(s: string) {
  clearTimeout(toast);
  $('notice').textContent = s;
  $('notice').classList.add('visible');
  toast = window.setTimeout(() => $('notice').classList.remove('visible'), 2100);
}
let high = 0;
function report(x: number, s: string) {
  high = Math.max(high, Math.min(100, x));
  $('stage').textContent = s;
  $('progress').textContent = high + '%';
  document.querySelector<HTMLElement>('.line i')!.style.width = high + '%';
}
async function init() {
  const app = await street(canvas, report),
    { cam } = app;
  const walker = new Walker(app.data.obstacles);
  const keys = new Set<string>();
  let spot = 0,
    dirty = true,
    moved = false,
    frame = 0,
    joystick = -1,
    drag = -1,
    joyX = 0,
    joyY = 0,
    lastX = 0,
    lastY = 0,
    tracking = false,
    lockRequest = false,
    poseID = 0;
  const coarse = matchMedia('(pointer:coarse)').matches;
  const ratio = () =>
    qa
      ? 1
      : quality === 'high'
        ? Math.min(devicePixelRatio * 1.35, 2)
        : quality === 'eco'
          ? Math.min(devicePixelRatio, 0.82)
          : Math.min(devicePixelRatio, coarse ? 1.6 : 1.25);
  function resize() {
    app.resize(ratio());
    cam.fov = cam.aspect < 1 ? 70 : 55;
    cam.updateProjectionMatrix();
    dirty = true;
    wake();
  }
  function render() {
    if (poseID) {
      app.pose(poseID);
      return app.draw();
    }
    const { x, y, phase, yaw, pitch, weight, eye } = walker;
    const shake = motion ? weight : 0;
    const side = 0.019 * Math.sin(phase) * shake;
    cam.position.set(
      x + Math.cos(yaw) * side,
      eye + shake * (0.016 * Math.cos(2 * phase) - 0.004 * Math.sin(4 * phase)),
      -y + Math.sin(yaw) * side,
    );
    cam.rotation.set(pitch, -yaw, 0.0038 * Math.sin(phase) * shake, 'YXZ');
    return app.draw();
  }
  function jump(to: number) {
    spot = (to + spots.length) % spots.length;
    const [name, x, y, yaw, pitch] = spots[spot];
    poseID = 0;
    clear();
    walker.set(x, y, yaw, pitch);
    $('current').textContent = name;
    dirty = true;
    resize();
  }
  function moveHint() {
    if (moved) return;
    moved = true;
    document.body.classList.add('moving');
  }
  function clear() {
    keys.clear();
    joystick = drag = -1;
    joyX = joyY = 0;
    walker.vx = walker.vy = walker.weight = 0;
    $('stick').querySelector('span')!.style.transform = '';
    dirty = true;
  }
  function look(dx: number, dy: number) {
    walker.yaw += dx * 0.00285;
    walker.pitch = Math.max(-1.48, Math.min(1.48, walker.pitch - dy * 0.00285));
    dirty = true;
    moveHint();
    wake();
  }
  let last = 0;
  function wake() {
    if (!frame && !document.hidden) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  function tick(t: number) {
    frame = 0;
    const dt = Math.min(0.1, Math.max(0, t - last) * 0.001);
    last = t;
    const press = (...names: string[]) => Number(names.some((k) => keys.has(k)));
    const r = press('KeyD') - press('KeyA') + joyX,
      f = press('KeyW', 'ArrowUp') - press('KeyS', 'ArrowDown') + joyY,
      turn = press('ArrowRight') - press('ArrowLeft');
    const active =
      !panel.open &&
      (!!(r || f || turn) ||
        !!walker.vx ||
        !!walker.vy ||
        walker.weight > 0.001 ||
        Math.abs(walker.eye - 1.6 - floor(walker.x, walker.y)) > 0.0001);
    if (active) {
      walker.yaw += turn * dt * 1.52;
      walker.advance(
        dt,
        r,
        f,
        !!press('ShiftLeft', 'ShiftRight') || Math.hypot(joyX, joyY) > 0.96,
        step,
      );
      dirty = true;
      moveHint();
      if (walker.travel > 2) {
        const y = walker.y;
        const place =
          y < -12
            ? 'Cross street'
            : y < 8
              ? 'The lane'
              : y < 12.45
                ? 'Rickshaw stand'
                : y < 19
                  ? 'Textile shops'
                  : y < 29
                    ? 'Under the trees'
                    : 'The bend';
        $('current').textContent = place;
        spot = spots.findIndex((a) => a[0] === place);
      }
    }
    if (dirty) {
      render();
      dirty = false;
    }
    if (active) frame = requestAnimationFrame(tick);
  }
  function close() {
    panel.close();
    canvas.focus({ preventScroll: true });
    wake();
  }
  function dialog(mode: string) {
    if (panel.open) close();
    if (document.pointerLockElement) document.exitPointerLock();
    clear();
    const views = mode === 'views';
    $('paneltag').textContent = views ? 'Kolkata · West Bengal' : 'Street walk';
    $('ptitle').textContent = views ? 'Viewpoints' : 'Controls & settings';
    const body = $('body');
    body.innerHTML = views
      ? spots
          .map(
            ([n], i) =>
              `<button class="spot ${i === spot ? 'chosen' : ''}" data-spot="${i}"><span>0${i + 1}</span>${n}<svg><use href="#i-next"/></svg></button>`,
          )
          .join('')
      : `${
          coarse
            ? '<p>Move with the left stick. Push it to the edge to walk faster. Drag anywhere else on the street to look around.</p>'
            : [
                ['Walk', 'W A S D'],
                ['Look around', 'Drag'],
                ['Turn', '← →'],
                ['Brisk walk', 'Shift'],
                ['Mouse look', 'L'],
                ['Release mouse', 'Esc'],
                ['Hide controls', 'C'],
                ['Return to start', 'R'],
              ]
                .map(
                  ([name, k]) =>
                    `<div class="row">${name}<span>${k
                      .split(' ')
                      .map((v) => `<kbd>${v}</kbd>`)
                      .join('')}</span></div>`,
                )
                .join('')
        }<hr><label class="pref">Resolution<select id="quality"><option value="eco">Light</option><option value="native">Standard</option><option value="high">High</option></select></label><label class="pref">Walking motion<input type="checkbox" id="motion" ${motion ? 'checked' : ''}></label><label class="pref">Footsteps<input type="checkbox" id="steps" ${unmuted ? 'checked' : ''}></label><button class="action" id="resume">Back to the street</button>`;
    if (views) {
      body.querySelectorAll<HTMLButtonElement>('button').forEach(
        (b) =>
          (b.onclick = () => {
            jump(Number(b.dataset.spot));
            close();
          }),
      );
    } else {
      const q = $<HTMLSelectElement>('quality');
      q.value = quality;
      q.onchange = () => {
        quality = q.value;
        save('detail', q.value);
        resize();
      };
      $('steps').onchange = () => {
        unmuted = $<HTMLInputElement>('steps').checked;
        audioStart();
        sound();
      };
      $('motion').onchange = () => {
        motion = $<HTMLInputElement>('motion').checked;
        save('motion', motion ? '1' : '0');
      };
      $('resume').onclick = close;
    }
    panel.showModal();
  }
  $('help').onclick = () => dialog('help');
  $('views').onclick = () => dialog('views');
  $('close').onclick = close;
  panel.onclick = (e) => {
    if (e.target === panel) {
      const b = panel.getBoundingClientRect();
      if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
        close();
    }
  };
  $('next').onclick = () => jump(spot + 1);
  $('prev').onclick = () => jump(spot - 1);
  $('reset').onclick = () => {
    jump(0);
    document.body.classList.remove('moving');
    moved = false;
  };
  $('mute').onclick = () => {
    unmuted = !unmuted;
    audioStart();
    sound();
    note(unmuted ? 'Footsteps on' : 'Footsteps off');
  };
  $('full').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      note('Fullscreen is unavailable');
    }
  };
  if (!document.fullscreenEnabled) $('full').hidden = true;
  document.onfullscreenchange = () => {
    icon('full', document.fullscreenElement ? 'exit' : 'expand');
    resize();
  };
  async function lock() {
    if (tracking) {
      document.exitPointerLock();
      return;
    }
    if (lockRequest) return;
    lockRequest = true;
    try {
      await canvas.requestPointerLock();
    } catch {
      note('Drag to look around');
    } finally {
      lockRequest = false;
    }
  }
  document.onpointerlockchange = () => {
    tracking = document.pointerLockElement === canvas;
    clear();
    wake();
    if (tracking) note('Esc releases the mouse');
  };
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 || drag >= 0) return;
    audioStart();
    canvas.focus({ preventScroll: true });
    if (tracking) return;
    drag = e.pointerId;
    canvas.setPointerCapture(drag);
    lastX = e.clientX;
    lastY = e.clientY;
  };
  canvas.onpointermove = (e) => {
    if (drag === e.pointerId && !tracking) {
      const m = e.pointerType === 'touch' ? 1.48 : 1;
      look((e.clientX - lastX) * m, (e.clientY - lastY) * m);
      lastX = e.clientX;
      lastY = e.clientY;
    }
  };
  document.onmousemove = (e) => {
    if (tracking) look(e.movementX, e.movementY);
  };
  canvas.onpointerup =
    canvas.onpointercancel =
    canvas.onlostpointercapture =
      (e) => {
        if (e.pointerId === drag) drag = -1;
      };
  canvas.ondblclick = (e) => {
    if (!coarse && !tracking) void lock();
  };
  const stick = $('stick');
  function deflect(e: PointerEvent) {
    if (e.pointerId !== joystick) return;
    const box = stick.getBoundingClientRect(),
      x = e.clientX - box.left - box.width / 2,
      y = e.clientY - box.top - box.height / 2;
    const d = Math.max(34, Math.hypot(x, y));
    joyX = x / d;
    joyY = -y / d;
    stick.querySelector('span')!.style.transform = `translate(${joyX * 32}px,${-joyY * 32}px)`;
    wake();
  }
  stick.onpointerdown = (e) => {
    if (joystick !== -1) return;
    audioStart();
    joystick = e.pointerId;
    stick.setPointerCapture(joystick);
    deflect(e);
  };
  stick.onpointermove = deflect;
  stick.onpointerup =
    stick.onpointercancel =
    stick.onlostpointercapture =
      (e) => {
        if (joystick !== e.pointerId) return;
        joystick = -1;
        joyX = joyY = 0;
        stick.querySelector('span')!.style.transform = '';
        wake();
      };
  window.onkeydown = (e) => {
    if (panel.open || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.code;
    if (
      [
        'KeyW',
        'KeyA',
        'KeyS',
        'KeyD',
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'ShiftLeft',
        'ShiftRight',
      ].includes(k)
    ) {
      e.preventDefault();
      if (!e.repeat) {
        keys.add(k);
        audioStart();
        wake();
      }
      return;
    }
    if (e.repeat) return;
    if (k === 'KeyH') dialog('help');
    if (k === 'KeyR') $('reset').click();
    if (k === 'KeyC') document.body.classList.toggle('clean');
    if (k === 'KeyF') $('full').click();
    if (k === 'KeyL') void lock();
    if (k === 'KeyM') $('mute').click();
    if (k === 'Escape') document.body.classList.remove('clean');
    if (/^Digit[1-6]$/.test(k)) jump(+k.slice(-1) - 1);
  };
  window.onkeyup = (e) => {
    keys.delete(e.code);
    wake();
  };
  window.onblur = () => {
    clear();
    wake();
  };
  document.onvisibilitychange = () => {
    if (document.hidden) {
      clear();
      cancelAnimationFrame(frame);
      frame = 0;
    } else resize();
  };
  window.onresize = resize;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    fail('The graphics context was lost. Reload to resume.');
  });
  sound();
  jump(0);
  render();
  report(100, 'Ready');
  hud.hidden = false;
  await document.fonts.ready;
  if (qa) {
    document.body.classList.add('clean');
    $('load').hidden = true;
    Object.assign(window, {
      gpu: app.gpu,
      showPose: (i: number) => {
        poseID = i;
        app.resize(1);
        app.pose(i);
        dirty = false;
        return app.draw();
      },
      walkTo: jump,
      probe: () => ({
        x: walker.x,
        y: walker.y,
        yaw: walker.yaw,
        pitch: walker.pitch,
        eye: walker.eye,
        steps: walker.step,
        travel: walker.travel,
        stats: app.stats(),
        panel: panel.open,
        spot,
        quality,
        motion,
        unmuted,
        tracking,
        drag,
        joystick,
      }),
      jumpTo: (x: number, y: number, yaw: number, pitch: number) => {
        clear();
        poseID = 0;
        walker.set(x, y, yaw, pitch);
        resize();
        return render();
      },
      redraw: () => render(),
      bench: (v: boolean) => app.draw(v),
      framesDrawn: () => app.renderer.info.render.frame,
      ride: (frameIndex: number, cull: boolean) => {
        const t = frameIndex / 63;
        cam.position.set(-0.41 + 0.5 * t, 1.6, -3.92 - 5.87 * t);
        cam.rotation.set(0.04, -0.085, 0, 'YXZ');
        return app.draw(cull);
      },
      ready: true,
    });
  } else {
    $('load').classList.add('done');
    setTimeout(() => ($('load').hidden = true), 450);
  }
}
function fail(msg: string) {
  $('load').hidden = false;
  $('load').classList.remove('done');
  $('progress').innerText = '';
  $('stage').textContent = msg;
  $('retry').hidden = false;
  $('retry').onclick = () => location.reload();
}
init().catch((err) => {
  console.error(err);
  fail('The street could not load. Check your connection and WebGL 2 support.');
});
