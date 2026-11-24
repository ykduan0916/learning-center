export function LearningStory() {
  return (
    <aside className="story" aria-hidden="true">
      <div className="story-copy">
        <div className="story-title">
          工作之外，
          <br />
          还有一个
          <br />
          <em>正在生长的你。</em>
        </div>
      </div>
      <svg
        className="scene"
        viewBox="0 0 460 360"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="glow">
            <stop stopColor="#5288a0" stopOpacity=".2" />
            <stop offset="1" stopColor="#5288a0" stopOpacity="0" />
          </radialGradient>
          <linearGradient
            id="paper"
            x1="70"
            y1="50"
            x2="320"
            y2="300"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#a7c8dc" />
            <stop offset="1" stopColor="#354a65" />
          </linearGradient>
          <linearGradient id="edge">
            <stop stopColor="#a5d9db" />
            <stop offset="1" stopColor="#556c9a" />
          </linearGradient>
        </defs>
        <ellipse cx="243" cy="235" rx="205" ry="116" fill="url(#glow)" />
        <ellipse
          cx="240"
          cy="251"
          rx="160"
          ry="61"
          stroke="#41617a"
          strokeOpacity=".4"
          transform="rotate(-12 240 251)"
        />
        <ellipse
          cx="240"
          cy="251"
          rx="127"
          ry="48"
          stroke="#41617a"
          strokeOpacity=".25"
          transform="rotate(-12 240 251)"
        />
        <g className="book">
          <path
            d="m93 219 127 54 147-76-123-42-151 64Z"
            fill="#243952"
            stroke="#526e89"
          />
          <path
            d="m93 219 0 13 127 55 147-77v-13l-147 76-127-54Z"
            fill="#1c2b40"
            stroke="#526e89"
          />
          <path d="m107 204 111 49 132-68-108-37-135 56Z" fill="url(#paper)" />
          <path
            d="m110 205 106 34 27-90-20 100-113-44Z"
            fill="#adc5d4"
            fillOpacity=".22"
          />
          <path
            d="m218 253 25-105m-116 55 75 29m-65-40 68 25m-55-38 60 22m53-38 62 22m-67-7 49 17m-54-1 31 11"
            stroke="#c7dfe8"
            strokeOpacity=".4"
          />
          <path d="m219 253 131-68" stroke="#d6ebef" strokeOpacity=".6" />
        </g>
        <g stroke="#7398b0" strokeOpacity=".65">
          <path d="m152 107 88-48 83 60-72 58-99-70Z" />
          <path d="m240 59 11 118m-99-70 171 12" strokeDasharray="3 6" />
          <path d="m251 177-8 32" strokeDasharray="3 6" />
        </g>
        <g className="star star-a">
          <circle cx="152" cy="107" r="22" fill="#1e3044" stroke="#7298ad" />
          <path
            d="m142 110 10-14 10 14m-17-4h14"
            stroke="#a7cad9"
            strokeWidth="1.5"
          />
        </g>
        <g className="star star-b">
          <circle cx="240" cy="59" r="17" fill="#273046" stroke="#9a94b9" />
          <path d="M240 49v20m-10-10h20" stroke="#c3b9df" />
        </g>
        <g className="star star-c">
          <circle cx="323" cy="119" r="26" fill="#2b3037" stroke="#a99b7f" />
          <path
            d="m312 126 8-11 8 5 7-13M313 132h23"
            stroke="#d8c7a3"
            strokeWidth="1.5"
          />
        </g>
        <g className="star star-d">
          <circle cx="251" cy="177" r="10" fill="url(#edge)" />
          <circle
            cx="251"
            cy="177"
            r="18"
            stroke="#80b5c8"
            strokeOpacity=".3"
          />
        </g>
        <g fill="#96b1c3">
          <circle cx="88" cy="138" r="1.5" />
          <circle cx="118" cy="57" r="1.5" />
          <circle cx="307" cy="48" r="1.5" />
          <circle cx="374" cy="163" r="1.5" />
          <circle cx="346" cy="236" r="1.5" />
          <circle cx="173" cy="30" r="1" />
          <circle cx="67" cy="249" r="1" />
          <circle cx="395" cy="78" r="1" />
          <circle cx="191" cy="156" r="1" />
        </g>
      </svg>
    </aside>
  );
}
