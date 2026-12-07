// The silhouette uses the native coordinates of the 965 × 616 hero photograph.
// Keeping the colour adjustment inside this path preserves the original studio lighting.
const silhouette = `
  M 575 8 C 584 9 588 17 602 19 C 609 19 611 25 623 26
  C 665 30 731 58 769 88 C 789 108 799 139 815 161
  C 841 183 878 186 908 197 C 924 201 930 207 926 222
  C 921 245 901 274 884 292 C 873 304 865 306 850 307
  C 806 306 784 328 761 344 C 748 353 738 346 730 346
  L 693 345 C 685 356 682 383 661 411 C 625 463 601 493 562 527
  C 551 550 532 580 514 599 C 504 617 469 621 429 609
  C 408 602 395 602 371 603 C 326 605 297 598 272 583
  C 248 569 225 543 204 545 C 187 545 180 562 166 568
  C 133 574 88 554 61 536 C 35 520 31 506 46 487
  C 68 462 85 438 105 426 C 118 419 132 417 142 413
  C 166 389 181 380 211 359 C 189 367 189 347 178 331
  C 155 310 130 272 130 239 C 131 233 155 225 166 217
  C 180 209 192 209 202 198 L 253 136 C 272 121 289 107 313 100
  C 339 91 360 89 378 80 C 390 75 405 68 416 63
  C 425 58 427 49 436 47 C 485 44 526 27 575 8 Z
`

export default function RecolouredShirt({ colour }: { colour: 'Krem' | 'Crna' }) {
  const black = colour === 'Crna'
  return (
    <svg className="hero-textile alternate" viewBox="0 0 965 616" role="img"
      aria-label={colour + ' majica s limeta zelenim spiralnim printom'}>
      <defs>
        <clipPath id="shirt-outline"><path d={silhouette} /></clipPath>
        <filter id="shirt-fabric" colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
          {/* The blue channel carries the weave and shading of the purple cotton. */}
          <feColorMatrix values="0 0 1 0 0  0 0 1 0 0  0 0 1 0 0  0 0 0 1 0" />
          <feComponentTransfer result="cotton">
            <feFuncR type="gamma" amplitude={black ? .415 : 1.08} exponent={black ? .95 : .61} offset=".008" />
            <feFuncG type="gamma" amplitude={black ? .405 : 1.04} exponent={black ? .95 : .62} offset=".008" />
            <feFuncB type="gamma" amplitude={black ? .43 : .97} exponent={black ? .95 : .64} offset=".008" />
          </feComponentTransfer>
          {/* Purple cloth has more blue than green. The lime ink and white handles retain their colour. */}
          <feColorMatrix in="SourceGraphic" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 -18 18 0 0" />
          <feComposite in="cotton" operator="in" />
        </filter>
      </defs>
      <image href="/brand/shirt.webp" width="965" height="616" />
      <g clipPath="url(#shirt-outline)">
        <image href="/brand/shirt.webp" width="965" height="616" filter="url(#shirt-fabric)" />
      </g>
    </svg>
  )
}
