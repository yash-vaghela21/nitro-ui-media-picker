import { useState } from 'react'
import { Pressable, ScrollView, Text } from 'react-native'
import * as ExpoPicker from 'expo-image-picker'
import { launchImageLibrary, type ImageLibraryOptions } from 'react-native-image-picker'

type Item = { width: number; height: number; size: number; uri: string }
type Run = () => Promise<Item[] | null>

const LIMIT = 6

const expo = (quality: number): Run => async () => {
  const result = await ExpoPicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: LIMIT,
    orderedSelection: true,
    quality,
  })
  if (result.canceled) return null
  return result.assets.map(a => ({ width: a.width, height: a.height, size: a.fileSize ?? -1, uri: a.uri }))
}

const rnip = (extra: Partial<ImageLibraryOptions>): Run => async () => {
  const result = await launchImageLibrary({ mediaType: 'photo', selectionLimit: LIMIT, ...extra })
  if (result.didCancel) return null
  if (result.errorCode) throw new Error(`${result.errorCode} ${result.errorMessage ?? ''}`)
  return (result.assets ?? []).map(a => ({ width: a.width ?? -1, height: a.height ?? -1, size: a.fileSize ?? -1, uri: a.uri ?? '' }))
}

const SCENARIOS: [string, Run][] = [
  ['expo original', expo(1)],
  ['expo q0.7', expo(0.7)],
  ['rnip original', rnip({})],
  ['rnip q0.7', rnip({ quality: 0.7 })],
  ['rnip 1080 q0.7', rnip({ maxWidth: 1080, maxHeight: 1080, quality: 0.7 })],
]

export default function App() {
  const [status, setStatus] = useState('Ready')

  const run = (label: string, call: Run) => async () => {
    const started = Date.now()
    console.log(`PICKBENCH start label="${label}" t=${started}`)
    setStatus(`${label}: picking`)
    try {
      const items = await call()
      const ended = Date.now()
      if (items === null) {
        console.log(`PICKBENCH cancel label="${label}"`)
        setStatus(`${label}: CANCELED`)
        return
      }
      const bytes = items.reduce((sum, item) => sum + item.size, 0)
      const dims = items.map(item => `${item.width}x${item.height}`).join(',')
      console.log(`PICKBENCH done label="${label}" n=${items.length} bytes=${bytes} dims=${dims} t=${ended} total_ms=${ended - started}`)
      setStatus(`${label}: DONE ${items.length} ${Math.round(bytes / 1024)} KB ${dims}`)
    } catch (error) {
      console.log(`PICKBENCH error label="${label}" ${String(error)}`)
      setStatus(`${label}: ERROR ${String(error)}`)
    }
  }

  return (
    <ScrollView contentContainerStyle={{ paddingTop: 60, paddingHorizontal: 20, gap: 10 }}>
      <Text style={{ fontSize: 26, fontWeight: 'bold' }}>RN picker bench</Text>
      {SCENARIOS.map(([label, call]) => (
        <Pressable key={label} onPress={run(label, call)} style={{ backgroundColor: '#e5e5ea', borderRadius: 10, padding: 12 }}>
          <Text style={{ color: '#007aff', fontSize: 16 }}>{label}</Text>
        </Pressable>
      ))}
      <Text>{status}</Text>
    </ScrollView>
  )
}
