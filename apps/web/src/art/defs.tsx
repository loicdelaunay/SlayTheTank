/** Filtres et dégradés partagés par tous les dessins (relief plastique, ombres, laiton des obus). */
export function ArtDefs() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <defs>
        <filter id="am-kit" x="-4%" y="-6%" width="108%" height="114%" colorInterpolationFilters="sRGB">
          <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .3 .5 .2 0 0" result="l" />
          <feGaussianBlur in="l" stdDeviation=".8" result="lb" />
          <feDiffuseLighting in="lb" surfaceScale="2.4" diffuseConstant="1.26" lightingColor="#fff4e0" result="df"><feDistantLight azimuth="232" elevation="53" /></feDiffuseLighting>
          <feComposite in="SourceGraphic" in2="df" operator="arithmetic" k1="1" k2=".05" k3="0" k4="0" result="m" />
          <feSpecularLighting in="lb" surfaceScale="2.2" specularConstant=".42" specularExponent="16" lightingColor="#ffedc4" result="sp"><feDistantLight azimuth="232" elevation="48" /></feSpecularLighting>
          <feComposite in="sp" in2="SourceAlpha" operator="in" result="sps" />
          <feComposite in="m" in2="SourceAlpha" operator="in" result="mm" />
          <feMerge><feMergeNode in="mm" /><feMergeNode in="sps" /></feMerge>
        </filter>
        <filter id="am-soft" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="5" /></filter>
        <filter id="am-blur1" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1" /></filter>
        <filter id="am-blur3" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.6" /></filter>
        <filter id="am-blur7" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="6.5" /></filter>
        <linearGradient id="am-brass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe9a8" /><stop offset=".35" stopColor="#dba53a" /><stop offset="1" stopColor="#7a5314" /></linearGradient>
        <linearGradient id="am-glass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset=".25" stopColor="#fff" stopOpacity=".08" /><stop offset="1" stopColor="#000" stopOpacity=".35" /></linearGradient>
        <linearGradient id="am-kraft" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#d9a869" /><stop offset="1" stopColor="#a87a43" /></linearGradient>
        <pattern id="am-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-32)"><path d="M0 0H7" stroke="#0b2c38" strokeWidth="1.4" /></pattern>
      </defs>
    </svg>
  );
}
