import { useEffect, useMemo, useState } from 'react'
import { Platform } from 'nitro-ui-core'
import {
  Image,
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  Text,
  useColorScheme,
  useSafeAreaInsets,
  View,
} from 'nitro-ui-renderer'
import { ImageFactory, ImageLoader } from 'nitro-ui-renderer/hybrids'
import {
  captureMedia,
  clearCache,
  getPendingResult,
  isCameraAvailable,
  pickMedia,
  ImagePickerError,
  type CaptureMediaOptions,
  type PickedAsset,
  type PickMediaOptions,
  type PickResult,
} from 'nitro-ui-media-picker'

const CAPTURES: { label: string; options: CaptureMediaOptions }[] = [
  { label: 'Take photo', options: {} },
  {
    label: 'Take photo, max 1080 px',
    options: { maxWidth: 1080, maxHeight: 1080, format: 'jpeg', quality: 0.7 },
  },
  {
    label: 'Record video, 5 s max',
    options: { kind: 'video', maxDuration: 5 },
  },
]

// Same selections and log lines as benchmark/rn, so the libraries are timed the same way.
const BENCH_LIMIT = 6
const BENCHES: { label: string; options: PickMediaOptions }[] = [
  {
    label: 'nitro original',
    options: { selectionLimit: BENCH_LIMIT, orderedSelection: true },
  },
  {
    label: 'nitro q0.7',
    options: {
      selectionLimit: BENCH_LIMIT,
      orderedSelection: true,
      format: 'jpeg',
      quality: 0.7,
    },
  },
  {
    label: 'nitro 1080 q0.7',
    options: {
      selectionLimit: BENCH_LIMIT,
      orderedSelection: true,
      format: 'jpeg',
      quality: 0.7,
      maxWidth: 1080,
      maxHeight: 1080,
    },
  },
]

const SCENARIOS: { label: string; options: PickMediaOptions }[] = [
  { label: 'One photo', options: {} },
  {
    label: 'Up to 10, in order',
    options: { selectionLimit: 10, orderedSelection: true },
  },
  {
    label: 'Photos and videos',
    options: { mediaKinds: ['image', 'video'], selectionLimit: 0 },
  },
  { label: 'One video', options: { mediaKinds: ['video'] } },
  {
    label: 'JPEG, max 1080 px',
    options: { format: 'jpeg', maxWidth: 1080, maxHeight: 1080, quality: 0.7 },
  },
]

const thumbnails = new Map<string, ImageLoader>()
function thumbnail(asset: PickedAsset): ImageLoader {
  let loader = thumbnails.get(asset.path)
  if (loader === undefined) {
    loader = new ImageLoader(async () => {
      const image = await ImageFactory.loadFromFileAsync(asset.path)
      const scale = 300 / Math.max(image.width, image.height)
      return scale < 1
        ? image.resizeAsync(
            Math.round(image.width * scale),
            Math.round(image.height * scale)
          )
        : image
    })
    thumbnails.set(asset.path, loader)
  }
  return loader
}

function useTap(action: () => void) {
  return useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = action
    return [gesture]
  }, [action])
}

function Button({ label, onPress }: { label: string; onPress: () => void }) {
  const gestures = useTap(onPress)
  return (
    <View
      gestureRecognizers={gestures}
      layout={{ paddingVertical: 12, paddingHorizontal: 16 }}
      style={{ background: 'rgba(120, 120, 128, 0.16)', cornerRadius: 12 }}
    >
      <Text fontSize={16} color={0x0a84ffff}>
        {label}
      </Text>
    </View>
  )
}

export function App() {
  const colorScheme = useColorScheme()
  const insets = useSafeAreaInsets()
  const textColor = colorScheme === 'dark' ? 'white' : 'black'
  // The latest few events stay visible, so an end-to-end run can check a sequence such as BUSY then CANCELED.
  const [events, setEvents] = useState<string[]>(['Ready'])
  const setStatus = (event: string) =>
    setEvents((current) => [event, ...current].slice(0, 4))
  const [assets, setAssets] = useState<PickedAsset[]>([])

  // A pick that finished while the app was not running, such as after Android ended it behind the picker.
  useEffect(() => {
    getPendingResult()
      .then((result) => {
        if (result === undefined || result.canceled) return
        setAssets(result.assets)
        setStatus(`PENDING: PICKED ${result.assets.length}`)
      })
      .catch(() => setStatus('PENDING: ERROR'))
  }, [])

  const run = (label: string, call: () => Promise<PickResult>) => async () => {
    setStatus(`${label}: picking…`)
    const started = performance.now()
    try {
      const result = await call()
      const elapsed = Math.round(performance.now() - started)
      if (result.canceled) {
        setStatus(`${label}: CANCELED`)
        return
      }
      setAssets(result.assets)
      setStatus(`${label}: PICKED ${result.assets.length} in ${elapsed} ms`)
    } catch (error) {
      const code = error instanceof ImagePickerError ? error.code : 'E_UNKNOWN'
      setStatus(`${label}: ERROR ${code}`)
    }
  }

  const bench = (label: string, options: PickMediaOptions) => async () => {
    const started = Date.now()
    console.log(`PICKBENCH start label="${label}" t=${started}`)
    setStatus(`${label}: picking`)
    try {
      const result = await pickMedia(options)
      const ended = Date.now()
      if (result.canceled) {
        console.log(`PICKBENCH cancel label="${label}"`)
        setStatus(`${label}: CANCELED`)
        return
      }
      const bytes = result.assets.reduce(
        (sum, asset) => sum + asset.fileSize,
        0
      )
      const dims = result.assets
        .map((asset) => `${asset.width}x${asset.height}`)
        .join(',')
      console.log(
        `PICKBENCH done label="${label}" n=${result.assets.length} bytes=${bytes} dims=${dims} t=${ended} total_ms=${ended - started}`
      )
      setStatus(
        `${label}: DONE ${result.assets.length} ${Math.round(bytes / 1024)} KB ${dims}`
      )
    } catch (error) {
      const code =
        error instanceof ImagePickerError ? error.code : String(error)
      console.log(`PICKBENCH error label="${label}" ${code}`)
      setStatus(`${label}: ERROR ${code}`)
    }
  }

  // Two calls in the same tick: the second must fail with E_BUSY while the first picker stays usable.
  const doubleCall = async () => {
    const outcomes = await Promise.allSettled([pickMedia(), pickMedia()])
    const describe = (
      outcome: PromiseSettledResult<Awaited<ReturnType<typeof pickMedia>>>
    ) =>
      outcome.status === 'fulfilled'
        ? outcome.value.canceled
          ? 'CANCELED'
          : `PICKED ${outcome.value.assets.length}`
        : `ERROR ${outcome.reason instanceof ImagePickerError ? outcome.reason.code : 'E_UNKNOWN'}`
    setStatus(
      `Double call: first ${describe(outcomes[0])}, second ${describe(outcomes[1])}`
    )
  }

  const clear = async () => {
    await clearCache()
    thumbnails.clear()
    setAssets([])
    setStatus('Cache cleared')
  }

  return (
    <ScrollView layout={{ flex: 1 }}>
      <ScrollViewContent
        layout={{
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: 20,
          gap: 10,
        }}
      >
        <Text fontSize={28} fontWeight="bold" color={textColor}>
          Image Picker
        </Text>
        <Text
          color={0x8e8e93ff}
        >{`${Platform.OS} · camera ${isCameraAvailable() ? 'available' : 'unavailable'}`}</Text>
        {SCENARIOS.map((scenario) => (
          <Button
            key={scenario.label}
            label={scenario.label}
            onPress={run(scenario.label, () => pickMedia(scenario.options))}
          />
        ))}
        {CAPTURES.map((capture) => (
          <Button
            key={capture.label}
            label={capture.label}
            onPress={run(capture.label, () => captureMedia(capture.options))}
          />
        ))}
        <Button label="Double call" onPress={doubleCall} />
        {BENCHES.map((item) => (
          <Button
            key={item.label}
            label={item.label}
            onPress={bench(item.label, item.options)}
          />
        ))}
        <Button label="Clear cache" onPress={clear} />
        {events.map((event, index) => (
          <Text
            key={`${index}-${event}`}
            fontSize={index === 0 ? 15 : 13}
            color={index === 0 ? textColor : 0x8e8e93ff}
          >
            {event}
          </Text>
        ))}
        {assets.map((asset) => (
          <View
            key={asset.path}
            layout={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}
          >
            {asset.kind === 'image' ? (
              <View
                layout={{ width: 64, height: 64, overflow: 'hidden' }}
                style={{ cornerRadius: 8 }}
              >
                <Image
                  image={thumbnail(asset)}
                  resizeMode="cover"
                  layout={{ width: 64, height: 64 }}
                />
              </View>
            ) : (
              <View
                layout={{
                  width: 64,
                  height: 64,
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
                style={{ background: 0x2c2c2eff, cornerRadius: 8 }}
              >
                <Text color="white">▶</Text>
              </View>
            )}
            <View layout={{ flex: 1 }}>
              <Text color={textColor} numberOfLines={1}>
                {asset.fileName}
              </Text>
              <Text fontSize={13} color={0x8e8e93ff}>
                {`${asset.kind} · ${asset.width}×${asset.height} · ${Math.round(asset.fileSize / 1024)} KB · ${asset.mimeType}${asset.duration !== undefined ? ` · ${asset.duration.toFixed(1)} s` : ''}`}
              </Text>
            </View>
          </View>
        ))}
      </ScrollViewContent>
    </ScrollView>
  )
}
