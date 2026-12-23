import type { ClientSurface } from 'claude-code'

const FRAMES_A_SECOND = 10
// Soft blue: white does not show on the light theme.
const COLOR = '#7f9fc8'
// A shape, not a dot, which reads as a decimal point beside a number. The last character keeps it from becoming an emoji.
const FLAKE = '❄\uFE0E'

/** Snow that falls behind the bar. It rests while the window is in the background or the person asked for less motion. */
export default function Snow(_: null, surface: ClientSurface<number>) {
  const { Box, Text } = surface.elements
  const { columns, rows, state: frame = 0 } = surface
  if (surface.state === undefined) {
    surface.every(1000 / FRAMES_A_SECOND, () => {
      if (surface.isWindowFocused && !surface.isMotionReduced) surface.setState((surface.state ?? 0) + 1)
    })
    surface.setState(0)
  }
  const seconds = frame / FRAMES_A_SECOND
  return (
    <Box width={columns} height={rows} overflow="hidden">
      {Array.from({ length: Math.floor(columns / 5) }, (_, i) => {
        const isNear = i % 3 === 0
        // The two fractions spread the flakes evenly with no visible pattern.
        const fallen = ((i * 0.4142) % 1 + (seconds * (isNear ? 0.55 : 0.35)) / (rows + 1)) % 1
        return (
          <Box key={String(i)} position="absolute" top={fallen * (rows + 1) - 1} left={((i * 0.618) % 1) * columns + Math.sin(seconds * 0.6 + i) * 0.8}>
            <Text size={isNear ? 'footnote' : 'caption'} color={COLOR} dimColor>{FLAKE}</Text>
          </Box>
        )
      })}
    </Box>
  )
}
