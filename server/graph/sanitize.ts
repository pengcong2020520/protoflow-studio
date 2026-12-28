import sanitize from 'sanitize-html'
import { withArtwork } from './artwork'
export function clean(html: string) {
  return withArtwork(html, cleanMarkup)
}

function cleanMarkup(html: string) {
  return sanitize(html, {
    allowedTags:
      'div section aside header footer main article span nav h1 h2 h3 h4 h5 p b small i strong em ul li ol button br label time hr table thead tr th td tbody progress mark'.split(
        ' ',
      ),
    allowedAttributes: {
      i: ['data-icon'],
      '*': [
        'style',
        'hidden',
        'data-action',
        'data-part',
        'class',
        'aria-label',
        'aria-selected',
        'aria-current',
        'aria-checked',
        'value',
        'max',
      ],
    },
    transformTags: {
      '*': (tagName, attribs) => {
        // Empty HTML boolean values are otherwise dropped by the sanitizer.
        if (Object.hasOwn(attribs, 'hidden')) attribs.hidden = 'hidden'
        const css = attribs.style
        if (css && /url\s*\(|@import|expression|image-set|\\|\/\*/i.test(css)) delete attribs.style
        return { tagName, attribs }
      },
    },
  })
}
