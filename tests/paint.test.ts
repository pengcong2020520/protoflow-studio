import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paintLayer, solidHex } from '../studio/paint'

test('editor accepts pasted RGB, ignores incomplete and invalid paint without destroying a gradient', () => {
  assert.equal(solidHex(' 2277ba '), '#2277BA')
  assert.equal(solidHex('#ffFA00'), '#FFFA00')
  const layer = {
    backgroundImage: 'linear-gradient(red, blue)',
    backgroundColor: 'transparent',
    color: '#222222',
  }
  const original = { ...layer }
  for (const value of ['#222', '#12', '333ggg', 'red', '##EEEEEE', '#ffffffff', '']) {
    assert.equal(solidHex(value), null)
    paintLayer(layer, 'backgroundColor', value)
    assert.deepEqual(layer, original)
  }
  paintLayer(layer, 'color', '000000')
  assert.equal(layer.backgroundImage, original.backgroundImage)
  paintLayer(layer, 'backgroundColor', '#a97120')
  assert.deepEqual(layer, { backgroundImage: 'none', backgroundColor: '#A97120', color: '#000000' })
})
