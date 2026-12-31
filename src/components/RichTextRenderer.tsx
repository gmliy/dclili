import type { DefaultNodeTypes, SerializedLinkNode } from '@payloadcms/richtext-lexical'
import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import {
  type JSXConvertersFunction,
  LinkJSXConverter,
  RichText,
} from '@payloadcms/richtext-lexical/react'

import { getMediaUrl } from '@/lib/payload'
import { sanitizeHref } from '@/lib/url'
import type { Media } from '@/payload-types'

const internalDocToHref = ({ linkNode }: { linkNode: SerializedLinkNode }): string => {
  const doc = linkNode.fields.doc
  if (!doc) return '#'
  const { relationTo, value } = doc
  const slug = typeof value === 'object' && value !== null && 'slug' in value ? String(value.slug) : ''
  if (!slug) return '#'

  if (relationTo === 'articles') return `/articles/${encodeURIComponent(slug)}`
  if (relationTo === 'galleries') return `/photos/${encodeURIComponent(slug)}`
  if (relationTo === 'videos') return `/videos/${encodeURIComponent(slug)}`
  return '#'
}

function createJsxConverters(directPresign: boolean): JSXConvertersFunction<DefaultNodeTypes> {
  const mediaOpts = directPresign ? { directPresign: true } : undefined
  const baseLinkConverters = LinkJSXConverter({ internalDocToHref })
  return ({ defaultConverters }) => ({
    ...defaultConverters,
    ...baseLinkConverters,
    link: (args) => {
      if (args.node.fields.linkType !== 'internal') {
        const safeUrl = sanitizeHref(args.node.fields.url, '#')
        const patchedNode = {
          ...args.node,
          fields: { ...args.node.fields, url: safeUrl },
        }
        const conv = baseLinkConverters.link
        return typeof conv === 'function' ? conv({ ...args, node: patchedNode }) : null
      }
      const conv = baseLinkConverters.link
      return typeof conv === 'function' ? conv(args) : null
    },
    autolink: (args) => {
      const safeUrl = sanitizeHref(args.node.fields.url, '#')
      const patchedNode = {
        ...args.node,
        fields: { ...args.node.fields, url: safeUrl },
      }
      const conv = baseLinkConverters.autolink
      return typeof conv === 'function' ? conv({ ...args, node: patchedNode }) : null
    },
    upload: ({ node }) => {
      const uploadDoc = node.value as Media | number | null | undefined
      if (!uploadDoc || typeof uploadDoc !== 'object') return null
      const largeUrl =
        getMediaUrl(uploadDoc, 'large', mediaOpts) || getMediaUrl(uploadDoc, 'original', mediaOpts)
      const cardUrl = getMediaUrl(uploadDoc, 'card', mediaOpts)
      if (!largeUrl) return null

    return (
      <figure className="my-6">
        <img
          src={largeUrl}
          srcSet={
            cardUrl && largeUrl && cardUrl !== largeUrl
              ? `${cardUrl} 720w, ${largeUrl} 1440w`
              : undefined
          }
          sizes="(max-width: 768px) 100vw, 720px"
          width={uploadDoc.sizes?.large?.width || uploadDoc.width || undefined}
          height={uploadDoc.sizes?.large?.height || uploadDoc.height || undefined}
          alt={uploadDoc.alt || uploadDoc.filename || '文章插图'}
          loading="lazy"
          decoding="async"
          className="h-auto w-full rounded-xl object-contain"
        />
        {uploadDoc.alt && (
          <figcaption
            className="mt-2 text-center text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            {uploadDoc.alt}
          </figcaption>
        )}
      </figure>
    )
    },
  })
}

const defaultJsxConverters = createJsxConverters(false)
const directPresignJsxConverters = createJsxConverters(true)

export function RichTextRenderer({
  data,
  directPresign = false,
}: {
  data: SerializedEditorState | null | undefined
  directPresign?: boolean
}) {
  if (!data) return null

  return (
    <div className="rich-text-content">
      <RichText
        data={data}
        converters={directPresign ? directPresignJsxConverters : defaultJsxConverters}
      />
    </div>
  )
}
