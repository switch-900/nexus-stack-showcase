// Moving and looking, for a thumb or a mouse.
//
//   stick    a visible joystick, bottom left: a touch that starts on it moves you
//   orbit    a drag anywhere else swings the camera round you, left-right and up-down
//   zoom     two fingers pinched, or the mouse wheel
//   keys     WASD or the arrows
//
// The stick has its own place so that the whole of the rest of the screen orbits:
// no half of the screen is ever given over to walking. Every way a touch can end
// (lifted, cancelled, taken by the system, the page hidden) lets go of it, so a
// lost finger can never leave the camera or the stick stuck.
//
//   const input = createTouch(canvas, stickElement)
//   input.move       // { x, y } each -1..1 (y = forward)
//   input.orbit()    // { dx, dy, zoom } since the last call: pixels dragged, and a factor

const REACH = 1.6 // a touch this many stick-radii from the stick's centre still takes it

export function createTouch(el, stickEl) {
  const keys = new Set()
  const pointers = new Map() // id -> { role, x, y }
  const stick = { x: 0, y: 0, cx: 0, cy: 0, r: 50 }
  const knob = stickEl?.firstElementChild
  let dx = 0
  let dy = 0
  let zoom = 1
  let pinch = 0
  // on a touch screen the stick is there from the start
  if (stickEl && globalThis.matchMedia?.('(pointer: coarse)').matches) stickEl.hidden = false

  // keys typed into a text field are not for the game
  const typing = (e) => {
    const at = e.composedPath?.()[0] ?? e.target
    return !!at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))
  }
  const keyDown = (e) => typing(e) || keys.add(e.code)
  const keyUp = (e) => keys.delete(e.code)

  const setStick = (x, y) => {
    stick.x = x
    stick.y = y
    if (knob) knob.style.transform = `translate(${x * stick.r * 0.6}px, ${-y * stick.r * 0.6}px)`
  }
  const orbiting = () => [...pointers.values()].filter((p) => p.role === 'orbit')
  const spread = () => {
    const [a, b] = orbiting()
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }

  const down = (e) => {
    let role = 'orbit'
    if (e.pointerType === 'touch' && stickEl) {
      stickEl.hidden = false // the stick shows itself to anyone using a finger
      const box = stickEl.getBoundingClientRect()
      stick.r = box.width / 2 || 50
      stick.cx = box.left + stick.r
      stick.cy = box.top + stick.r
      const taken = [...pointers.values()].some((p) => p.role === 'stick')
      if (!taken && Math.hypot(e.clientX - stick.cx, e.clientY - stick.cy) < stick.r * REACH) role = 'stick'
    }
    pointers.set(e.pointerId, { role, x: e.clientX, y: e.clientY })
    try {
      el.setPointerCapture(e.pointerId)
    } catch {} // the pointer may already be gone
    pinch = spread()
    if (role === 'stick') drag(e)
  }
  const drag = (e) => {
    const p = pointers.get(e.pointerId)
    if (!p) return
    const mx = e.clientX - p.x
    const my = e.clientY - p.y
    p.x = e.clientX
    p.y = e.clientY
    if (p.role === 'stick') {
      const sx = (p.x - stick.cx) / stick.r
      const sy = (p.y - stick.cy) / stick.r
      const len = Math.max(1, Math.hypot(sx, sy))
      return setStick(sx / len, -sy / len)
    }
    if (orbiting().length >= 2) {
      // two fingers: the distance between them is the zoom
      const now = spread()
      if (pinch > 0 && now > 0) zoom *= pinch / now
      pinch = now
      return
    }
    dx += mx
    dy += my
  }
  const up = (e) => {
    const p = pointers.get(e.pointerId)
    if (!p) return
    pointers.delete(e.pointerId)
    if (p.role === 'stick') setStick(0, 0)
    pinch = spread()
  }
  const letGo = () => {
    pointers.clear()
    keys.clear()
    setStick(0, 0)
    pinch = 0
  }
  const wheel = (e) => {
    e.preventDefault()
    zoom *= Math.exp(e.deltaY * 0.0012)
  }
  const hidden = () => document.hidden && letGo()
  const menu = (e) => e.preventDefault()

  addEventListener('keydown', keyDown)
  addEventListener('keyup', keyUp)
  addEventListener('blur', letGo)
  document.addEventListener('visibilitychange', hidden)
  el.addEventListener('pointerdown', down)
  el.addEventListener('pointermove', drag)
  el.addEventListener('pointerup', up)
  el.addEventListener('pointercancel', up)
  el.addEventListener('lostpointercapture', up)
  el.addEventListener('wheel', wheel, { passive: false })
  el.addEventListener('contextmenu', menu)

  const key = (...codes) => codes.some((c) => keys.has(c))
  const move = { x: 0, y: 0 }
  return {
    get move() {
      const x = (key('KeyD', 'ArrowRight') ? 1 : 0) - (key('KeyA', 'ArrowLeft') ? 1 : 0) + stick.x
      const y = (key('KeyW', 'ArrowUp') ? 1 : 0) - (key('KeyS', 'ArrowDown') ? 1 : 0) + stick.y
      const len = Math.max(1, Math.hypot(x, y))
      move.x = x / len
      move.y = y / len
      return move
    },
    orbit() {
      const out = { dx, dy, zoom }
      dx = dy = 0
      zoom = 1
      return out
    },
    dispose() {
      removeEventListener('keydown', keyDown)
      removeEventListener('keyup', keyUp)
      removeEventListener('blur', letGo)
      document.removeEventListener('visibilitychange', hidden)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', drag)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('lostpointercapture', up)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('contextmenu', menu)
    },
  }
}
