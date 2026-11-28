// Sky and weather: the sun crossing the sky, night and stars, cloud, rain, snow,
// wind and lightning. All of it drawn with three.js and steered by four numbers:
//
//   weather.want = { time, storm, rain, snow }   what it should become
//   weather.update(dt, focus)                    eases towards that, every frame
//
//   time   0 midnight, 0.25 sunrise, 0.5 noon, 0.75 sunset
//   storm  0 clear sky .. 1 black cloud, with lightning
//   rain   0 .. 1       snow  0 .. 1
//
// Wind comes from a noise function you pass in (the stack's tooloud Perlin noise
// when it has loaded), so gusts rise and fall the way weather does.

import * as THREE from 'three'

const DROPS = 7000
const FLAKES = 5000
const BOX = { x: 90, y: 50, z: 90 } // the block of air round the camera that rain and snow fall through

export function createWeather({ root, sun, sky, getScene, heightAt, noise = (x, y) => 0.5 + 0.5 * Math.sin(x * 1.3 + Math.sin(y * 0.7)), random = Math.random }) {
  const now = { time: 0.42, storm: 0, rain: 0, snow: 0 }
  const weather = { now, want: { ...now }, noise, onThunder: null, wind: { x: 0, z: 0 } }
  const night = new THREE.Color(0x05070d)
  const day = new THREE.Color(0x7fb2e5)
  const dusk = new THREE.Color(0xf08a4b)
  const cloud = new THREE.Color(0x2a2f3a)
  const tint = new THREE.Color()
  const fog = new THREE.FogExp2(0x7fb2e5, 0.0002)

  // rain: each drop a short streak
  const rain = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xaac4e6, transparent: true, opacity: 0 }))
  const drops = new Float32Array(DROPS * 6)
  rain.geometry.setAttribute('position', new THREE.BufferAttribute(drops, 3).setUsage(THREE.DynamicDrawUsage))
  // snow: each flake a soft point
  const snow = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0xffffff, size: 0.22, transparent: true, opacity: 0, depthWrite: false }))
  const flakes = new Float32Array(FLAKES * 3)
  snow.geometry.setAttribute('position', new THREE.BufferAttribute(flakes, 3).setUsage(THREE.DynamicDrawUsage))
  for (let i = 0; i < DROPS; i++) drops.set([(random() - 0.5) * BOX.x, random() * BOX.y, (random() - 0.5) * BOX.z], i * 6)
  for (let i = 0; i < FLAKES; i++) flakes.set([(random() - 0.5) * BOX.x, random() * BOX.y, (random() - 0.5) * BOX.z], i * 3)

  // stars: a dome of points, seen only at night
  const starAt = new Float32Array(1500 * 3)
  for (let i = 0; i < 1500; i++) {
    const a = random() * Math.PI * 2
    const up = Math.acos(random() * 0.95)
    starAt.set([Math.sin(up) * Math.cos(a) * 20000, Math.cos(up) * 20000 + 500, Math.sin(up) * Math.sin(a) * 20000], i * 3)
  }
  const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(starAt, 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }))

  // lightning: a jagged line from the cloud to the ground, for an instant
  const bolt = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3)), new THREE.LineBasicMaterial({ color: 0xffffff, fog: false }))
  bolt.visible = false
  for (const thing of [rain, snow, stars, bolt]) (thing.frustumCulled = false), root.add(thing)

  let clock = 0
  let flash = 0
  let nextBolt = 3

  function strike(focus) {
    const x = focus.x + (random() - 0.5) * 260
    const z = focus.z + (random() - 0.5) * 260
    const at = bolt.geometry.attributes.position
    for (let i = 0; i < 14; i++) {
      const t = i / 13
      const wander = i === 13 ? 0 : 14 // it lands where it lands; on the way down it jumps about
      at.setXYZ(i, x + (random() - 0.5) * wander, 220 * (1 - t) + heightAt(x, z) * t, z + (random() - 0.5) * wander)
    }
    at.needsUpdate = true
    bolt.visible = true
    flash = 0.16
    // thunder follows, later the further off it struck
    weather.onThunder?.(Math.hypot(x - focus.x, z - focus.z))
  }

  /** Ease towards what is wanted and draw this frame's sky. `focus` is where the camera is looking. */
  weather.update = (dt, focus) => {
    clock += dt
    const ease = Math.min(1, dt * 0.9)
    // time runs forwards round the clock, never backwards through the night
    const ahead = (((weather.want.time - now.time) % 1) + 1) % 1
    now.time = (now.time + ahead * ease) % 1
    for (const key of ['storm', 'rain', 'snow']) now[key] += (weather.want[key] - now[key]) * ease

    // the sun: up at noon, under the ground at midnight
    const turn = now.time * Math.PI * 2
    const high = -Math.cos(turn)
    const light = Math.max(0, Math.min(1, high * 1.6 + 0.25))
    sun.position.set(Math.sin(turn) * 0.9, Math.max(high, 0.08), 0.35)
    tint.copy(night).lerp(day, light)
    tint.lerp(dusk, Math.max(0, 0.5 - Math.abs(high) * 2.2) * 0.9) // orange when the sun is on the horizon
    tint.lerp(cloud, now.storm * 0.85).lerp(cloud, now.snow * 0.3)
    flash = Math.max(0, flash - dt)
    const lit = flash > 0 ? 1 : 0
    if (!lit) bolt.visible = false
    sun.intensity = 1.7 * light * (1 - now.storm * 0.75) + 0.05
    sun.color.setHex(0xffe2b8).lerp(dusk, Math.max(0, 0.4 - Math.abs(high) * 2))
    sky.intensity = 0.22 + 0.5 * light * (1 - now.storm * 0.4) + lit * 2.5
    const scene = getScene()
    scene.background.copy(tint).lerp(new THREE.Color(0xdfe6ff), lit * 0.6)
    fog.color.copy(scene.background)
    fog.density = 0.00012 + now.storm * 0.0035 + now.snow * 0.004 + now.rain * 0.0015
    scene.fog = fog
    stars.material.opacity = Math.max(0, 1 - light * 2.5) * (1 - now.storm)
    stars.position.set(focus.x, 0, focus.z)

    // wind: gusts from the noise, stronger in a storm
    const gust = weather.noise(clock * 0.15, 3.7)
    const from = weather.noise(clock * 0.03, 9.1) * Math.PI * 2
    const speed = (2 + now.storm * 16) * (0.4 + gust)
    weather.wind.x = Math.cos(from) * speed
    weather.wind.z = Math.sin(from) * speed

    rain.material.opacity = Math.min(0.75, now.rain)
    rain.visible = now.rain > 0.02
    snow.material.opacity = Math.min(0.95, now.snow * 1.2)
    snow.visible = now.snow > 0.02
    const floor = heightAt(focus.x, focus.z)
    if (rain.visible) {
      const fall = 26
      for (let i = 0; i < DROPS * 6; i += 6) {
        let y = drops[i + 1] - fall * dt
        let x = drops[i] + weather.wind.x * dt
        let z = drops[i + 2] + weather.wind.z * dt
        if (y < 0) (y += BOX.y), (x = (random() - 0.5) * BOX.x), (z = (random() - 0.5) * BOX.z)
        drops[i] = x
        drops[i + 1] = y
        drops[i + 2] = z
        // the tail of the streak, back along the way it fell
        drops[i + 3] = x - weather.wind.x * 0.035
        drops[i + 4] = y + fall * 0.035
        drops[i + 5] = z - weather.wind.z * 0.035
      }
      rain.geometry.attributes.position.needsUpdate = true
      rain.position.set(focus.x, floor, focus.z)
    }
    if (snow.visible) {
      for (let i = 0; i < FLAKES * 3; i += 3) {
        const sway = weather.noise(i * 0.01 + clock * 0.4, flakes[i + 1] * 0.1) - 0.5
        flakes[i] += (weather.wind.x * 0.35 + sway * 2) * dt
        flakes[i + 2] += (weather.wind.z * 0.35 + sway * 2) * dt
        flakes[i + 1] -= 1.6 * dt
        if (flakes[i + 1] < 0 || Math.abs(flakes[i]) > BOX.x / 2 || Math.abs(flakes[i + 2]) > BOX.z / 2) flakes.set([(random() - 0.5) * BOX.x, flakes[i + 1] < 0 ? BOX.y : flakes[i + 1], (random() - 0.5) * BOX.z], i)
      }
      snow.geometry.attributes.position.needsUpdate = true
      snow.position.set(focus.x, floor, focus.z)
    }

    if (now.storm > 0.6 && (nextBolt -= dt) <= 0) {
      nextBolt = 1.5 + random() * 5
      strike(focus)
    }
  }
  return weather
}
