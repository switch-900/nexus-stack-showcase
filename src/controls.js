// The controls: a panel that drops down from the Menu button. It is drawn with
// lil-gui, loaded from chain. If lil-gui cannot be read, the same controls are drawn
// with plain page elements, so nothing is ever out of reach.
//
//   const controls = await createControls(panelElement, loadGui)
//   const sim = controls.folder('Simulation')
//   sim.range('Population', settings, 'population', 0, 60, 1, apply)
//   sim.choice('Network', settings, 'network', ['LumaMesh', 'simulated'], apply)
//   sim.action('Start', start)
//
// Every control also keeps its setting in the page address through `remember`.

export async function createControls(panel, loadGui, remember = () => {}) {
  let GUI = null
  try {
    GUI = (await loadGui()).GUI
  } catch {} // no chain, no lil-gui: plain elements below
  const changed = (key, apply) => async (value) => {
    remember(key, value)
    await apply?.(value)
  }

  if (GUI) {
    const gui = new GUI({ container: panel, title: 'Nexus Stack Showcase', width: 250 })
    return {
      kind: 'lil-gui',
      folder(title, open = true) {
        const f = gui.addFolder(title)
        if (!open) f.close()
        return {
          range: (label, obj, key, min, max, step, apply) => f.add(obj, key, min, max, step).name(label).onFinishChange(changed(key, apply)),
          choice: (label, obj, key, options, apply) => f.add(obj, key, options).name(label).onChange(changed(key, apply)),
          action: (label, fn) => f.add({ fn }, 'fn').name(label),
        }
      },
      refresh: () => gui.controllersRecursive().forEach((c) => c.updateDisplay()),
    }
  }

  const refreshers = []
  const el = (tag, props, parent) => Object.assign(parent.appendChild(document.createElement(tag)), props)
  return {
    kind: 'plain',
    folder(title, open = true) {
      const box = el('details', { open }, panel)
      el('summary', { textContent: title }, box)
      const row = (label) => el('span', { textContent: label }, el('label', {}, box)).parentNode
      return {
        range(label, obj, key, min, max, step, apply) {
          const line = row(label)
          const out = el('b', { textContent: obj[key] }, line)
          const input = el('input', { type: 'range', min, max, step, value: obj[key] }, line)
          input.oninput = () => (out.textContent = input.value)
          input.onchange = () => ((obj[key] = Number(input.value)), changed(key, apply)(obj[key]))
          refreshers.push(() => ((input.value = obj[key]), (out.textContent = obj[key])))
        },
        choice(label, obj, key, options, apply) {
          const select = el('select', {}, row(label))
          for (const option of options) el('option', { textContent: option, value: option }, select)
          select.value = obj[key]
          select.onchange = () => {
            obj[key] = typeof options[0] === 'number' ? Number(select.value) : select.value
            changed(key, apply)(obj[key])
          }
          refreshers.push(() => (select.value = obj[key]))
        },
        action: (label, fn) => el('button', { textContent: label, onclick: fn }, box),
      }
    },
    refresh: () => refreshers.forEach((fn) => fn()),
  }
}

/** Text put on the page as text, never as markup: what avatars and people say is not trusted. */
export function lines(element, rows) {
  element.textContent = rows.filter(Boolean).join('\n')
}
