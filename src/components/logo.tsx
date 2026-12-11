import { useState } from 'react'
import { brandColor } from '../lib/brands'

/**
 * A company's own logo, as small as a favicon: it is the icon the company publishes for its
 * website, fetched by the browser from a public icon service (Google's, then DuckDuckGo's).
 * Nothing is drawn or stored here. If neither service has it, or the page is offline, the
 * company's initial is shown instead, on the company's own colour where that is known. Only the company's web address is sent, never anything
 * about the trip.
 */
const OFFLINE = import.meta.env.MODE === 'singlefile' // the chat preview cannot load outside pictures

const sources = (domain: string) => [`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`, `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`]

export function Logo({ domain, name, size = 18 }: { domain: string; name: string; size?: number }) {
  const [step, setStep] = useState(0)
  const list = OFFLINE || !domain ? [] : sources(domain)
  const style = { width: size, height: size }
  if (step >= list.length) {
    const tint = brandColor(domain)
    return (
      <span className="logo logo-letter" style={{ ...style, fontSize: Math.round(size * 0.58), ...(tint ? { background: tint.bg, color: tint.fg } : {}) }} aria-hidden="true">
        {name.trim().charAt(0).toUpperCase()}
      </span>
    )
  }
  return (
    <img
      key={step}
      className="logo"
      src={list[step]}
      alt=""
      style={style}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setStep(step + 1)}
      // Google answers an unknown site with a tiny generic globe: treat that as "not found".
      onLoad={(e) => step === 0 && e.currentTarget.naturalWidth <= 16 && setStep(1)}
    />
  )
}
