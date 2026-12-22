/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { intensityColor } from './calendar.js'
import {
  fetchContributionRange,
  fetchExtendedStreakData,
  fetchFollowingStreakData
} from './history.js'
import {
  createContributionPalette,
  DEFAULT_CONTRIBUTION_COLOR
} from './palette.js'
import { contributionIntensity } from './utils.js'

vi.mock('./history.js', () => ({
  fetchContributionRange: vi.fn(),
  fetchExtendedStreakData: vi.fn(),
  // By default nothing follows the visible period.
  fetchFollowingStreakData: vi.fn(async (_username, days) => days)
}))

const NativeMutationObserver = globalThis.MutationObserver
const nativeObservers = []

const day = (date, count = 1) => ({ date: new Date(date), count })
const showCalendar = (days) => {
  document.body.innerHTML = `
    <style>
      .ContributionCalendar-day[data-level="0"] { fill: rgb(235, 237, 240); }
      .ContributionCalendar-day[data-level="1"] { fill: rgb(155, 233, 168); }
      .ContributionCalendar-day[data-level="2"] { fill: rgb(64, 196, 99); }
      .ContributionCalendar-day[data-level="3"] { fill: rgb(48, 161, 78); }
      .ContributionCalendar-day[data-level="4"] { fill: rgb(33, 110, 57); }
    </style>
    <div class="vcard-names-container"></div>
    <main><section class="js-yearly-contributions">
      <h2>Contributions</h2><div><div class="js-calendar-graph">
        <table class="js-calendar-graph-table"><tbody><tr>${days
          .map(
            (d, i) =>
              `<td class="ContributionCalendar-day" data-date="${d.date.toISOString().slice(0, 10)}" data-level="${d.count === 0 ? 0 : Math.min(i + 1, 4)}" data-ix="0" aria-labelledby="tip-${i}" style="width:10px;"></td>`
          )
          .join('')}</tr></tbody></table>
        ${days.map((d, i) => `<tool-tip id="tip-${i}">${d.count} contributions on a day</tool-tip>`).join('')}
      </div></div>
      <div id="user-activity-overview">
        <svg class="js-activity-overview-graph" aria-label="Contribution types">
          <path class="js-highlight-blob" d="M 50 48 L 51 50 L 50 53 L 6 50 Z" fill="#40c463" stroke="#40c463" opacity="0.5" />
          <line class="activity-overview-axis" x1="0" y1="50" x2="100" y2="50" />
          <line class="activity-overview-axis" x1="50" y1="0" x2="50" y2="100" />
          <ellipse class="activity-overview-point" cx="6" cy="50" rx="3" ry="3" fill="white" />
          <text>94% Commits</text><text>3% Pull requests</text>
          <text>2% Code review</text><text>1% Issues</text>
        </svg>
      </div>
    </section><section id="js-contribution-activity" class="contribution-activity">
      <h2>Contribution activity</h2>
      <div class="Progress" role="img" aria-label="59% of commits">
        <span class="Progress-item rounded-2" style="width:59%;background-color:#30a14e"></span>
      </div>
      <span class="repo-language-color" style="background-color:#f1e05a"></span>
    </section></main>`
}

let onNavigate
let onThemeChange
let onSystemThemeChange
let onPageMutation
let systemTheme
const renderedHeights = []
const renderedColors = []
const clearChart = vi.fn(() => {
  renderedHeights.length = 0
  renderedColors.length = 0
})

beforeEach(() => {
  vi.resetModules()
  renderedHeights.length = 0
  renderedColors.length = 0
  onNavigate = null
  onThemeChange = null
  onSystemThemeChange = null
  onPageMutation = null
  delete document.documentElement.dataset.colorMode
  localStorage.clear()
  vi.spyOn(document, 'addEventListener').mockImplementation(
    (name, listener) => {
      if (name === 'turbo:load') onNavigate = listener
    }
  )
  systemTheme = {
    matches: false,
    addEventListener: (_event, listener) => {
      onSystemThemeChange = listener
    }
  }
  vi.stubGlobal('matchMedia', () => systemTheme)
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback) {
        this.callback = callback
      }
      observe(target) {
        if (target === document.documentElement) onThemeChange = this.callback
        else onPageMutation = this.callback
      }
      disconnect() {}
    }
  )
  vi.stubGlobal('obelisk', {
    Point: class {},
    Point3D: class {},
    PixelView: class {
      clear = clearChart
      renderObject() {}
    },
    CubeDimension: class {
      constructor(_x, _y, height) {
        renderedHeights.push(height)
      }
    },
    CubeColor: class {
      getByHorizontalColor(color) {
        renderedColors.push(color)
        return 0
      }
    },
    Cube: class {}
  })
  window.history.replaceState(null, '', '/old-profile')
})

afterEach(() => {
  for (const observer of nativeObservers.splice(0)) observer.disconnect()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  document.body.innerHTML = ''
})

it.each([
  { days: [day('2024-01-01', 0), day('2024-01-02', 12)], average: 6 },
  { days: [day('2024-01-01', 5)], average: 5 },
  { days: [day('2024-01-01', 0)], average: 0 }
])(
  'shows an average of $average per day for the displayed dates',
  async ({ days, average }) => {
    window.history.replaceState(null, '', '/')
    showCalendar(days)
    await import('./iso.js')

    const stats = document.querySelector('.ic-cubes-view')
    expect(stats.textContent).toContain(`Average: ${average} / day`)
  }
)

const outlierCalendar = () => [
  day('2024-01-01', 0),
  day('2024-01-02', 10),
  day('2024-01-03', 609)
]

const palette = createContributionPalette(DEFAULT_CONTRIBUTION_COLOR).levels
const calendarColors = () =>
  [...document.querySelectorAll('td.ContributionCalendar-day')].map((element) =>
    element.style.getPropertyValue('--ic-intensity-color')
  )
const calendarData = () => ({
  days: [...document.querySelectorAll('td.ContributionCalendar-day')].map(
    (element) => ({
      ...element.dataset,
      tooltip: element.getAttribute('aria-labelledby'),
      width: element.style.width,
      height: element.style.height
    })
  ),
  tooltips: [...document.querySelectorAll('tool-tip')].map(
    (element) => element.outerHTML
  )
})
const expectedColors = (scale, counts = [0, 10, 609], stops = palette) =>
  counts.map((count) =>
    intensityColor(
      contributionIntensity(count, Math.max(...counts), scale),
      stops
    )
  )

const LEGACY_VIEWS = {
  squares: ['squares'],
  cubes: ['cubes'],
  both: ['cubes', 'squares']
}
const enabledViews = () =>
  [...document.querySelector('.js-yearly-contributions').classList]
    .filter((name) => name.startsWith('ic-view-'))
    .map((name) => name.slice('ic-view-'.length))

const mockChromeStorage = (settings = {}) => {
  let onChanged
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: (_keys, callback) => callback(settings),
        set: vi.fn()
      },
      onChanged: {
        addListener: (listener) => {
          onChanged = listener
        }
      }
    }
  })
  return (changes, area = 'local') => onChanged(changes, area)
}

it.each([
  ['square-root', 'Square root', [3, 15, 103]],
  ['logarithmic', 'Logarithmic', [3, 40, 103]]
])(
  'switches to %s and back while preserving counts and 3D colors',
  async (scale, label, heights) => {
    const notify = mockChromeStorage()
    showCalendar(outlierCalendar())
    await import('./iso.js')
    await vi.waitFor(() => expect(renderedHeights).toEqual([3, 4, 103]))

    const canvas = document.getElementById('isometric-contributions')
    const stats = document
      .getElementById('ic-height-scale-label')
      .closest('.position-absolute')
    const scaleLabel = document.getElementById('ic-height-scale-label')
    const statValues = () =>
      [...stats.querySelectorAll('span:not(#ic-height-scale-label)')].map(
        (span) => span.textContent
      )
    const originalStats = statValues()
    const originalCalendar = calendarData()
    const originalColors = [...renderedColors]
    const originalOverview = document.getElementById(
      'user-activity-overview'
    ).innerHTML
    expect(document.getElementById('ic-height-scale')).toBeNull()
    expect(canvas.getAttribute('aria-label')).toContain('linear')
    expect(scaleLabel.textContent).toBe('Scale: Linear')
    expect(clearChart).toHaveBeenCalledTimes(1)

    notify({ heightScale: { newValue: scale } })
    expect(renderedHeights).toEqual(heights)
    expect(renderedColors).toEqual(originalColors)
    expect(clearChart).toHaveBeenCalledTimes(2)
    expect(canvas.getAttribute('aria-label')).toContain(label.toLowerCase())
    expect(canvas.title).not.toBe('')
    expect(scaleLabel.textContent).toBe(`Scale: ${label}`)
    expect(scaleLabel.title).toBe(canvas.title)
    expect(statValues()).toEqual(originalStats)
    expect(calendarData()).toEqual(originalCalendar)
    expect(calendarColors()).toEqual(expectedColors(scale))
    expect(document.getElementById('user-activity-overview').innerHTML).toBe(
      originalOverview
    )

    notify({ heightScale: { newValue: 'linear' } })
    expect(renderedHeights).toEqual([3, 4, 103])
    expect(renderedColors).toEqual(originalColors)
    expect(clearChart).toHaveBeenCalledTimes(3)
    expect(canvas.getAttribute('aria-label')).toContain('linear')
    expect(scaleLabel.textContent).toBe('Scale: Linear')
    expect(calendarColors()).toEqual(expectedColors('linear'))
  }
)

it.each(['GitHub theme', 'OS preference'])(
  'refreshes cube colors after a %s change without changing statistics or heights',
  async (source) => {
    showCalendar(outlierCalendar())
    await import('./iso.js')
    await vi.waitFor(() => expect(renderedHeights).toEqual([3, 4, 103]))
    const originalStats = document.querySelector(
      '.ic-contributions-wrapper'
    ).textContent
    const originalColors = [...renderedColors]
    if (source === 'GitHub theme')
      document.documentElement.dataset.colorMode = 'dark'
    else systemTheme.matches = true
    const notify =
      source === 'GitHub theme' ? onThemeChange : onSystemThemeChange
    notify()
    const darkPalette = createContributionPalette(
      DEFAULT_CONTRIBUTION_COLOR,
      true
    ).levels
    expect(renderedColors).toEqual(
      [0, 2, 3].map((level) => Number.parseInt(darkPalette[level].slice(1), 16))
    )
    expect(calendarColors()).toEqual(
      expectedColors('linear', undefined, darkPalette)
    )
    expect(renderedColors).not.toEqual(originalColors)
    expect(renderedHeights).toEqual([3, 4, 103])
    expect(
      document.querySelector('.ic-contributions-wrapper').textContent
    ).toBe(originalStats)
    expect(
      [...document.querySelectorAll('.ic-contribution-legend span')].map(
        (node) => node.dataset.level
      )
    ).toEqual(['0', '1', '2', '3', '4'])
    document.body.innerHTML = ''
    expect(() => notify()).not.toThrow()
  }
)

it.each([
  ['localStorage', 'square-root', [3, 15, 103]],
  ['chrome.storage.local', 'square-root', [3, 15, 103]],
  ['localStorage', 'logarithmic', [3, 40, 103]],
  ['chrome.storage.local', 'logarithmic', [3, 40, 103]]
])(
  'restores a %s preference for %s and keeps it after navigation',
  async (storageType, scale, heights) => {
    if (storageType === 'chrome.storage.local') {
      mockChromeStorage({ heightScale: scale, toggleSetting: 'both' })
    } else {
      localStorage.setItem('heightScale', scale)
      localStorage.setItem('toggleSetting', 'both')
    }
    showCalendar(outlierCalendar())
    await import('./iso.js')
    await vi.waitFor(() => expect(renderedHeights).toEqual(heights))
    expect(calendarColors()).toEqual(expectedColors(scale))
    expect(
      document
        .getElementById('isometric-contributions')
        .getAttribute('aria-label')
    ).toContain(scale.replace('-', ' '))
    expect(enabledViews()).toEqual(['squares', 'cubes'])

    window.history.replaceState(null, '', '/new-profile')
    showCalendar(outlierCalendar())
    onNavigate()
    expect(renderedHeights).toEqual(heights)
    expect(calendarColors()).toEqual(expectedColors(scale))
    expect(enabledViews()).toEqual(['squares', 'cubes'])
  }
)

it.each(['squares', 'both'])(
  'updates 2D intensity immediately in %s mode and retains it across view changes',
  async (view) => {
    const notify = mockChromeStorage({ toggleSetting: view })
    showCalendar(outlierCalendar())
    await import('./iso.js')
    await vi.waitFor(() =>
      expect(calendarColors()).toEqual(expectedColors('linear'))
    )
    notify({ heightScale: { newValue: 'logarithmic' } })
    expect(calendarColors()).toEqual(expectedColors('logarithmic'))
    expect(enabledViews().sort()).toEqual([...LEGACY_VIEWS[view]].sort())
    for (const views of [['cubes'], ['squares'], ['cubes', 'squares']]) {
      notify({ views: { newValue: views } })
      expect(enabledViews().sort()).toEqual([...views].sort())
      expect(calendarColors()).toEqual(expectedColors('logarithmic'))
    }
  }
)

it.each(['linear', 'square-root', 'logarithmic'])(
  '%s keeps an empty year neutral and a one-contribution year at maximum',
  async (scale) => {
    mockChromeStorage({ heightScale: scale })
    showCalendar([day('2024-01-01', 0), day('2024-12-31', 0)])
    await import('./iso.js')
    await vi.waitFor(() =>
      expect(calendarColors()).toEqual([palette[0], palette[0]])
    )
    expect(
      document.getElementById('ic-calendar-scale-label').textContent
    ).toContain('Peak: 0/day')
    showCalendar([day('2023-01-01', 0), day('2023-12-31', 1)])
    window.history.replaceState(null, '', '/new-profile?from=2023-01-01')
    onNavigate()
    expect(calendarColors()).toEqual([palette[0], palette[4]])
    expect(renderedHeights).toEqual([3, 103])
  }
)

it('updates 2D intensity colors on GitHub theme and system theme changes', async () => {
  mockChromeStorage({ heightScale: 'square-root' })
  showCalendar(outlierCalendar())
  await import('./iso.js')
  await vi.waitFor(() =>
    expect(calendarColors()).toEqual(expectedColors('square-root'))
  )
  const darkPalette = createContributionPalette(
    DEFAULT_CONTRIBUTION_COLOR,
    true
  ).levels
  document.documentElement.dataset.colorMode = 'dark'
  onThemeChange()
  const darkColors = [0, 10, 609].map((count) =>
    intensityColor(
      contributionIntensity(count, 609, 'square-root'),
      darkPalette
    )
  )
  expect(calendarColors()).toEqual(darkColors)
  const darkCubeColors = [0, 2, 3].map((level) =>
    Number.parseInt(darkPalette[level].slice(1), 16)
  )
  expect(renderedColors).toEqual(darkCubeColors)
  document.documentElement.dataset.colorMode = 'auto'
  systemTheme.matches = true
  onSystemThemeChange()
  expect(calendarColors()).toEqual(darkColors)
  expect(renderedColors).toEqual(darkCubeColors)
  systemTheme.matches = false
  onThemeChange()
  expect(calendarColors()).toEqual(expectedColors('square-root'))
})

it('can reinitialize the same calendar without sampling scaled 2D colors for 3D', async () => {
  mockChromeStorage({ heightScale: 'logarithmic' })
  showCalendar(outlierCalendar())
  await import('./iso.js')
  await vi.waitFor(() =>
    expect(calendarColors()).toEqual(expectedColors('logarithmic'))
  )
  const originalColors = [...renderedColors]
  onNavigate()
  expect(renderedColors).toEqual(originalColors)
  expect(calendarColors()).toEqual(expectedColors('logarithmic'))
  expect(document.querySelectorAll('#ic-calendar-scale-label')).toHaveLength(1)
})

it.each(['missing', 'loading'])(
  'waits for exact counts before scaling a calendar with a %s tooltip',
  async (state) => {
    mockChromeStorage({ heightScale: 'square-root' })
    showCalendar(outlierCalendar())
    const tooltip = document.getElementById('tip-1')
    if (state === 'missing') tooltip.remove()
    else tooltip.textContent = 'Loading...'
    await import('./iso.js')
    await vi.waitFor(() => expect(onNavigate).toBeTypeOf('function'))
    expect(document.querySelector('.ic-contributions-wrapper')).toBeNull()
    expect(
      document.querySelector('.js-calendar-graph').classList
    ).not.toContain('ic-calendar-scaled')

    tooltip.textContent = '10 contributions on January 2nd.'
    if (state === 'missing')
      document.querySelector('.js-calendar-graph').append(tooltip)
    onPageMutation()
    expect(calendarColors()).toEqual(expectedColors('square-root'))
    expect(
      document.querySelector('.ic-contributions-wrapper .f2').textContent
    ).toBe('619')
  }
)

it.each(['text', 'association'])(
  'initializes through real DOM observations after delayed tooltip %s hydration',
  async (hydration) => {
    vi.stubGlobal(
      'MutationObserver',
      class extends NativeMutationObserver {
        constructor(callback) {
          super(callback)
          nativeObservers.push(this)
        }
      }
    )
    mockChromeStorage({ heightScale: 'logarithmic' })
    showCalendar(outlierCalendar())
    const tooltip = document.getElementById('tip-1')
    const element = document.querySelector('[data-date="2024-01-02"]')
    if (hydration === 'text') tooltip.textContent = 'Loading...'
    else element.removeAttribute('aria-labelledby')
    await import('./iso.js')
    await vi.waitFor(() => expect(onNavigate).toBeTypeOf('function'))
    expect(document.querySelector('.ic-contributions-wrapper')).toBeNull()
    if (hydration === 'text')
      tooltip.firstChild.data = '10 contributions on January 2nd.'
    else element.setAttribute('aria-labelledby', tooltip.id)
    await vi.waitFor(() =>
      expect(calendarColors()).toEqual(expectedColors('logarithmic'))
    )
    // The renderer's own legend, style, and accessibility mutations must settle.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(clearChart).toHaveBeenCalledTimes(1)
  }
)

it('falls back to linear for an unrecognized stored height scale', async () => {
  localStorage.setItem('heightScale', 'unknown')
  showCalendar(outlierCalendar())
  await import('./iso.js')
  await vi.waitFor(() => expect(renderedHeights).toEqual([3, 4, 103]))
  expect(
    document
      .getElementById('isometric-contributions')
      .getAttribute('aria-label')
  ).toContain('linear')
})

it('ignores unrelated storage changes and resets a removed setting to linear', async () => {
  const notify = mockChromeStorage({ heightScale: 'square-root' })
  showCalendar(outlierCalendar())
  await import('./iso.js')
  await vi.waitFor(() => expect(renderedHeights).toEqual([3, 15, 103]))
  notify({ heightScale: { newValue: 'logarithmic' } }, 'sync')
  notify({ toggleSetting: { newValue: 'squares' } })
  notify({ heightScale: { newValue: 'square-root' } })
  expect(clearChart).toHaveBeenCalledTimes(1)
  notify({ heightScale: { oldValue: 'square-root' } })
  expect(renderedHeights).toEqual([3, 4, 103])
})

it('remembers changes made while no chart is present for the next profile', async () => {
  const notify = mockChromeStorage()
  await import('./iso.js')
  await vi.waitFor(() => expect(onNavigate).toBeTypeOf('function'))
  expect(() =>
    notify({ heightScale: { newValue: 'logarithmic' } })
  ).not.toThrow()
  showCalendar(outlierCalendar())
  onNavigate()
  expect(renderedHeights).toEqual([3, 40, 103])
})

const expectPalette = (
  color,
  dark = false,
  scale = 'linear',
  cubesShown = true
) => {
  const palette = createContributionPalette(color, dark)
  const box = document.querySelector('.js-yearly-contributions')
  palette.levels.forEach((shade, level) => {
    expect(box.style.getPropertyValue(`--ic-level-${level}`)).toBe(shade)
  })
  expect(box.style.getPropertyValue('--ic-accent')).toBe(palette.accent)
  const activity = document.getElementById('js-contribution-activity')
  expect(activity.classList).toContain('ic-activity-themed')
  expect(activity.style.getPropertyValue('--ic-accent')).toBe(palette.accent)
  expect(calendarColors()).toEqual(
    expectedColors(scale, undefined, palette.levels)
  )
  if (!cubesShown) return
  expect(renderedColors).toEqual(
    [0, 2, 3].map((level) =>
      Number.parseInt(palette.levels[level].slice(1), 16)
    )
  )
}

it.each(
  ['squares', 'cubes', 'both'].flatMap((view) =>
    ['linear', 'square-root', 'logarithmic'].map((scale) => [view, scale])
  )
)(
  'updates colors in %s with %s heights without changing any contribution data',
  async (view, scale) => {
    const notify = mockChromeStorage({
      toggleSetting: view,
      heightScale: scale
    })
    showCalendar(outlierCalendar())
    const originalCalendar = calendarData()
    const originalOverview = document.getElementById(
      'user-activity-overview'
    ).innerHTML
    const originalActivity = document.getElementById(
      'js-contribution-activity'
    ).innerHTML
    const cubesShown = view !== 'squares'
    await import('./iso.js')
    await vi.waitFor(() =>
      expect(calendarColors()).toEqual(expectedColors(scale))
    )
    // A hidden 3D view is not drawn at all.
    expect(renderedColors).toHaveLength(cubesShown ? 3 : 0)
    expectPalette(DEFAULT_CONTRIBUTION_COLOR, false, scale, cubesShown)
    const originalHeights = [...renderedHeights]
    const originalStats = document.querySelector(
      '.ic-contributions-wrapper'
    ).textContent
    notify({ contributionColor: { newValue: '#d040a0' } })
    expectPalette('#d040a0', false, scale, cubesShown)
    expect(document.getElementById('user-activity-overview').innerHTML).toBe(
      originalOverview
    )
    expect(document.getElementById('js-contribution-activity').innerHTML).toBe(
      originalActivity
    )
    expect(renderedHeights).toEqual(originalHeights)
    expect(calendarData()).toEqual(originalCalendar)
    expect(
      document.querySelector('.ic-contributions-wrapper').textContent
    ).toBe(originalStats)
    expect(enabledViews().sort()).toEqual([...LEGACY_VIEWS[view]].sort())
    notify({ contributionColor: { oldValue: '#d040a0' } })
    expectPalette(DEFAULT_CONTRIBUTION_COLOR, false, scale, cubesShown)
    if (!cubesShown) {
      expect(renderedColors).toHaveLength(0)
      // Showing the 3D view draws it once, with the current color and scale.
      notify({ views: { newValue: ['cubes', 'squares'] } })
      expectPalette(DEFAULT_CONTRIBUTION_COLOR, false, scale)
      expect(renderedHeights).toEqual(
        ['linear', 'square-root', 'logarithmic'].includes(scale)
          ? {
              linear: [3, 4, 103],
              'square-root': [3, 15, 103],
              logarithmic: [3, 40, 103]
            }[scale]
          : []
      )
      expect(clearChart).toHaveBeenCalledTimes(1)
    }
    expect(document.getElementById('user-activity-overview').innerHTML).toBe(
      originalOverview
    )
    expect(document.getElementById('js-contribution-activity').innerHTML).toBe(
      originalActivity
    )
  }
)

it('themes a timeline loaded after the calendar and preserves appended activity data', async () => {
  const notify = mockChromeStorage({ contributionColor: '#aa00cc' })
  showCalendar(outlierCalendar())
  const timeline = document.getElementById('js-contribution-activity')
  const originalActivity = timeline.innerHTML
  timeline.remove()
  await import('./iso.js')
  await vi.waitFor(() => expect(onPageMutation).toBeTypeOf('function'))
  document.querySelector('main').append(timeline)
  onPageMutation()
  expectPalette('#aa00cc')
  const bar = timeline.querySelector('.Progress').cloneNode(true)
  bar.setAttribute('aria-label', '1% of commits')
  bar.firstElementChild.style.width = '1%'
  timeline.append(bar)
  const appendedMarkup = timeline.innerHTML
  onPageMutation()
  notify({ contributionColor: { newValue: '#ee8800' } })
  expectPalette('#ee8800')
  expect(timeline.innerHTML).toBe(appendedMarkup)
  expect(timeline.innerHTML).toContain(originalActivity)
})

it.each(['localStorage', 'chrome.storage.local'])(
  'restores the %s color after reloads, profile changes, and year changes',
  async (storageType) => {
    if (storageType === 'localStorage') {
      localStorage.setItem('contributionColor', '#ad3050')
    } else {
      mockChromeStorage({ contributionColor: '#ad3050' })
    }
    showCalendar(outlierCalendar())
    await import('./iso.js')
    await vi.waitFor(() => expect(renderedColors).toHaveLength(3))
    expectPalette('#ad3050')
    for (const location of ['/new-profile', '/new-profile?from=2023-01-01']) {
      window.history.replaceState(null, '', location)
      showCalendar(outlierCalendar())
      onNavigate()
      expectPalette('#ad3050')
    }
  }
)

it('updates an existing chart for GitHub theme changes and system theme changes', async () => {
  mockChromeStorage({ contributionColor: '#ffff00' })
  showCalendar(outlierCalendar())
  await import('./iso.js')
  await vi.waitFor(() => expect(renderedColors).toHaveLength(3))
  const heights = [...renderedHeights]
  const stats = document.querySelector('.ic-contributions-wrapper').textContent
  document.documentElement.dataset.colorMode = 'dark'
  onThemeChange()
  expectPalette('#ffff00', true)
  document.documentElement.dataset.colorMode = 'light'
  systemTheme.matches = true
  onSystemThemeChange()
  expectPalette('#ffff00', false)
  document.documentElement.dataset.colorMode = 'auto'
  onThemeChange()
  expectPalette('#ffff00', true)
  expect(renderedHeights).toEqual(heights)
  expect(document.querySelector('.ic-contributions-wrapper').textContent).toBe(
    stats
  )
})

it('remembers color changes without a chart and ignores invalid or unrelated updates', async () => {
  const notify = mockChromeStorage()
  await import('./iso.js')
  await vi.waitFor(() => expect(onNavigate).toBeTypeOf('function'))
  notify({ contributionColor: { newValue: '#aa00cc' } })
  showCalendar(outlierCalendar())
  onNavigate()
  expectPalette('#aa00cc')
  notify({ contributionColor: { newValue: '#ff0000' } }, 'sync')
  expectPalette('#aa00cc')
  notify({ contributionColor: { newValue: 'invalid' } })
  expectPalette(DEFAULT_CONTRIBUTION_COLOR)
})

it.each(['another profile', 'another year on the same profile'])(
  'ignores a delayed historical response after navigating to %s',
  async (destination) => {
    const oldDays = [day('2024-01-01'), day('2024-01-02')]
    showCalendar(oldDays)
    let resolveOld
    let resolveNew
    fetchExtendedStreakData
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveNew = resolve
          })
      )

    await import('./iso.js')
    await vi.waitFor(() =>
      expect(fetchExtendedStreakData).toHaveBeenCalledTimes(1)
    )
    const oldSignal = fetchExtendedStreakData.mock.calls[0][3]
    window.history.replaceState(
      null,
      '',
      destination === 'another profile'
        ? '/new-profile'
        : '/old-profile?tab=overview&from=2023-01-01'
    )
    const newDays = [day('2023-01-01')]
    showCalendar(newDays)
    onNavigate()
    expect(oldSignal.aborted).toBe(true)
    expect(fetchExtendedStreakData).toHaveBeenCalledTimes(2)

    resolveNew(newDays)
    await vi.waitFor(() =>
      expect(
        document.getElementById('ic-streak-longest-count').textContent
      ).toBe('1 days')
    )
    resolveOld([day('2023-12-31'), ...oldDays])
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(document.getElementById('ic-streak-longest-count').textContent).toBe(
      '1 days'
    )
    expect(document.getElementById('ic-streak-longest-dates').textContent).toBe(
      'Jan 1 → Jan 1'
    )
  }
)

const boundaryCalendar = (firstDayActive = true) =>
  Array.from({ length: 20 }, (_, i) =>
    day(
      `2024-01-${String(i + 1).padStart(2, '0')}`,
      (i < 5 && (i > 0 || firstDayActive)) || i >= 10 ? 1 : 0
    )
  )

it('extends a shorter boundary streak that can exceed the visible longest', async () => {
  const current = boundaryCalendar()
  const historical = Array.from({ length: 100 }, (_, i) => ({
    date: new Date(Date.UTC(2023, 8, 23 + i)),
    count: 1
  }))
  showCalendar(current)
  fetchExtendedStreakData.mockResolvedValueOnce([...historical, ...current])
  await import('./iso.js')
  await vi.waitFor(() =>
    expect(document.getElementById('ic-streak-longest-count').textContent).toBe(
      '105 days'
    )
  )
  expect(fetchExtendedStreakData).toHaveBeenCalledTimes(1)
  expect(document.getElementById('ic-streak-current-count').textContent).toBe(
    '10 days'
  )
})

it('continues a streak past the end of a past period', async () => {
  // The period ends on an active day: 10 days so far, 30 more in the next year.
  const current = boundaryCalendar(false)
  const following = Array.from({ length: 30 }, (_, i) => ({
    date: new Date(Date.UTC(2024, 0, 21 + i)),
    count: 1
  }))
  // A longer streak entirely after the period does not belong to it.
  const later = Array.from({ length: 60 }, (_, i) => ({
    date: new Date(Date.UTC(2024, 1, 21 + i)),
    count: 1
  }))
  showCalendar(current)
  fetchFollowingStreakData.mockImplementationOnce(async (_user, days) => [
    ...days,
    ...following,
    { date: new Date(Date.UTC(2024, 1, 20)), count: 0 },
    ...later
  ])
  await import('./iso.js')
  await vi.waitFor(() =>
    expect(document.getElementById('ic-streak-longest-count').textContent).toBe(
      '40 days'
    )
  )
  expect(fetchFollowingStreakData).toHaveBeenCalledTimes(1)
  expect(fetchExtendedStreakData).not.toHaveBeenCalled()
  expect(document.getElementById('ic-streak-longest-dates').textContent).toBe(
    'Jan 11 → Feb 19'
  )
})

it('does not look past today for the current period', async () => {
  const today = new Date()
  const key = (offset) =>
    new Date(
      Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() - offset)
    )
      .toISOString()
      .slice(0, 10)
  showCalendar([day(key(2), 0), day(key(1), 1), day(key(0), 1)])
  await import('./iso.js')
  await vi.waitFor(() => expect(renderedHeights.length).toBeGreaterThan(0))
  expect(fetchFollowingStreakData).not.toHaveBeenCalled()
})

it('skips historical requests when the first visible day is inactive', async () => {
  showCalendar(boundaryCalendar(false))
  await import('./iso.js')
  await vi.waitFor(() =>
    expect(document.getElementById('ic-streak-longest-count').textContent).toBe(
      '10 days'
    )
  )
  expect(fetchExtendedStreakData).not.toHaveBeenCalled()
})

const lineHistory = (days) => {
  const first = days[0].date.getTime()
  return Array.from({ length: 391 }, (_, index) => ({
    date: new Date(first - (391 - index) * 86400000),
    count: 2
  }))
}
const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
const lineView = () => document.querySelector('.ic-line-view')
const lineStats = () =>
  lineView().querySelector('.ic-line-stats').textContent.replace(/\s+/g, ' ')

it('shows the line view with the year before once it loads', async () => {
  const request = deferred()
  fetchContributionRange.mockReturnValue(request.promise)
  mockChromeStorage({ views: ['line'] })
  const days = outlierCalendar()
  showCalendar(days)
  await import('./iso.js')
  await vi.waitFor(() => expect(lineView().querySelector('svg')).not.toBeNull())
  expect(enabledViews()).toEqual(['line'])
  expect(fetchContributionRange).toHaveBeenCalledTimes(1)
  const [username, start, end] = fetchContributionRange.mock.calls[0]
  expect(username).toBe('old-profile')
  expect(start.toISOString().slice(0, 10)).toBe('2022-12-06')
  expect(end.toISOString().slice(0, 10)).toBe('2023-12-31')
  expect(lineView().querySelector('.ic-line-previous')).toBeNull()
  expect(lineStats()).toContain('Loading the year before')

  request.resolve(lineHistory(days))
  await vi.waitFor(() =>
    expect(lineView().querySelector('.ic-line-previous')).not.toBeNull()
  )
  expect(lineStats()).toContain('619 vs 6 the year before')
  // The 3D view keeps its statistics; they are hidden with it.
  expect(document.querySelector('.ic-cubes-view .position-absolute')).not.toBe(
    null
  )
})

it('keeps the line view working when the year before cannot load', async () => {
  fetchContributionRange.mockRejectedValue(new Error('offline'))
  mockChromeStorage({ views: ['line', 'squares'] })
  showCalendar(outlierCalendar())
  await import('./iso.js')
  await vi.waitFor(() =>
    expect(lineStats()).toContain('The year before is unavailable')
  )
  expect(enabledViews()).toEqual(['squares', 'line'])
})

it('switches the line measure and remembers it', async () => {
  fetchContributionRange.mockResolvedValue(null)
  const notify = mockChromeStorage({ views: ['line'] })
  showCalendar(outlierCalendar())
  await import('./iso.js')
  await vi.waitFor(() => expect(lineView().querySelector('svg')).not.toBeNull())
  lineView().querySelector('[data-ic-line-mode="cumulative"]').click()
  expect(chrome.storage.local.set).toHaveBeenCalledWith({
    lineMode: 'cumulative'
  })
  expect(lineView().querySelector('.ic-line-area')).not.toBeNull()
  notify({ lineMode: { newValue: 'activity' } })
  expect(lineView().querySelector('.ic-line-area')).toBeNull()
  expect(lineView().querySelector('.ic-line-bar')).not.toBeNull()
})

it('loads the line view only once it is turned on, and only once', async () => {
  fetchContributionRange.mockResolvedValue(null)
  const notify = mockChromeStorage({ lineMode: 'cumulative' })
  showCalendar(outlierCalendar())
  await import('./iso.js')
  await vi.waitFor(() => expect(renderedHeights).toHaveLength(3))
  expect(enabledViews()).toEqual(['cubes'])
  expect(lineView().childElementCount).toBe(0)
  expect(fetchContributionRange).not.toHaveBeenCalled()

  notify({ views: { newValue: ['cubes', 'line'] } })
  expect(enabledViews()).toEqual(['cubes', 'line'])
  expect(lineView().querySelector('.ic-line-area')).not.toBeNull()
  await vi.waitFor(() => expect(lineStats()).toContain('unavailable'))
  notify({ views: { newValue: ['squares'] } })
  expect(enabledViews()).toEqual(['squares'])
  notify({ views: { newValue: ['line'] } })
  expect(fetchContributionRange).toHaveBeenCalledTimes(1)
  notify({ views: { newValue: [] } })
  expect(enabledViews()).toEqual(['cubes'])
})

it('ignores a comparison that finishes after navigating to another profile', async () => {
  const first = deferred()
  fetchContributionRange.mockReturnValueOnce(first.promise)
  fetchContributionRange.mockReturnValueOnce(new Promise(() => {}))
  mockChromeStorage({ views: ['line'] })
  const days = outlierCalendar()
  showCalendar(days)
  await import('./iso.js')
  await vi.waitFor(() =>
    expect(fetchContributionRange).toHaveBeenCalledTimes(1)
  )
  expect(fetchContributionRange.mock.calls[0][3].aborted).toBe(false)

  window.history.replaceState(null, '', '/new-profile')
  showCalendar(days)
  onNavigate()
  expect(fetchContributionRange.mock.calls[0][3].aborted).toBe(true)
  expect(fetchContributionRange).toHaveBeenCalledTimes(2)
  expect(fetchContributionRange.mock.calls[1][0]).toBe('new-profile')
  first.resolve(lineHistory(days))
  await first.promise
  await Promise.resolve()
  expect(lineView().querySelector('.ic-line-previous')).toBeNull()
  expect(lineStats()).toContain('Loading the year before')
})

it('themes the year list and adds Past year, including a list loaded later', async () => {
  const notify = mockChromeStorage({ contributionColor: '#aa00cc' })
  showCalendar(outlierCalendar())
  await import('./iso.js')
  await vi.waitFor(() => expect(onPageMutation).toBeTypeOf('function'))
  const years = document.createElement('div')
  years.className = 'js-profile-timeline-year-list'
  years.innerHTML =
    '<ol class="filter-list"><li><a class="js-year-link filter-item selected" aria-current="true">2026</a></li><li><a class="js-year-link filter-item">2025</a></li></ol>'
  document.querySelector('main').append(years)
  document.querySelector('.js-yearly-contributions h2').textContent =
    '619 contributions in the last year'
  onPageMutation()
  const css = () => document.getElementById('ic-year-list-theme').textContent
  expect(css()).toContain(createContributionPalette('#aa00cc').emphasis)
  // The default profile URL is the past-year view.
  const pastYear = years.querySelector('.ic-past-year')
  expect(pastYear.classList).toContain('selected')
  expect(pastYear.getAttribute('href')).toBe('/old-profile')
  // GitHub's year switching needs its selected year to stay marked.
  expect(years.querySelector('.js-year-link.selected')).not.toBeNull()

  notify({ contributionColor: { newValue: '#ee8800' } })
  expect(css()).toContain(createContributionPalette('#ee8800').emphasis)
  document.documentElement.dataset.colorMode = 'dark'
  onThemeChange()
  expect(css()).toContain(createContributionPalette('#ee8800', true).emphasis)
  onPageMutation()
  expect(years.querySelectorAll('.ic-past-year')).toHaveLength(1)
})

it('ignores page mutations made inside its own charts', async () => {
  mockChromeStorage()
  showCalendar(outlierCalendar())
  await import('./iso.js')
  await vi.waitFor(() => expect(onPageMutation).toBeTypeOf('function'))
  const years = document.createElement('div')
  years.className = 'js-profile-timeline-year-list'
  years.innerHTML =
    '<ol class="filter-list"><li><a class="js-year-link filter-item selected">2026</a></li></ol>'
  document.querySelector('main').append(years)
  const ownNode = document.querySelector('.ic-contributions-wrapper').firstChild
  onPageMutation([{ target: ownNode }])
  expect(years.querySelector('.ic-past-year')).toBeNull()
  onPageMutation([{ target: ownNode }, { target: years }])
  expect(years.querySelector('.ic-past-year')).not.toBeNull()
})
