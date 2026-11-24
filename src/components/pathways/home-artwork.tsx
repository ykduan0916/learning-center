"use client";
import { useId } from "react";

export function HomeIcon({
  name,
  className = "",
}: {
  name:
    "arrow" | "search" | "user" | "book" | "clock" | "edit" | "route" | "star";
  className?: string;
}) {
  const paths = {
    arrow: (
      <>
        <path d="M4 12h15M13 6l6 6-6 6" />
      </>
    ),
    search: (
      <>
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m16 16 5 5" />
      </>
    ),
    user: (
      <>
        <circle cx="12" cy="8" r="3.5" />
        <path d="M5 21v-2a7 7 0 0 1 14 0v2" />
      </>
    ),
    book: (
      <>
        <path d="M12 5v15M3 4c4-1 6 0 9 2 3-2 5-3 9-2v14c-4-1-6 0-9 2-3-2-5-3-9-2Z" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 6v6l4 2" />
      </>
    ),
    edit: (
      <>
        <path d="m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-5-5L4 14Z" />
      </>
    ),
    route: (
      <>
        <circle cx="5" cy="5" r="2" />
        <circle cx="19" cy="19" r="2" />
        <path d="M8 5h8a4 4 0 0 1 0 8H8a3 3 0 0 0 0 6h8" />
      </>
    ),
    star: (
      <>
        <path d="m12 2 2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4Z" />
      </>
    ),
  };
  return (
    <svg
      className={`home-icon ${className}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

/** Original editorial illustrations, not charts of measured learning outcomes. */
export function TopicArtwork({
  topic,
  className = "",
}: {
  topic: string;
  className?: string;
}) {
  const id = useId().replaceAll(":", "");
  return (
    <svg
      className={`home-topic-art ${className}`}
      viewBox="0 0 360 150"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`${id}-glow`}>
          <stop stopColor="currentColor" stopOpacity=".22" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-glass`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="currentColor" stopOpacity=".23" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".025" />
        </linearGradient>
      </defs>
      <ellipse cx="210" cy="85" rx="160" ry="100" fill={`url(#${id}-glow)`} />
      <g stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round">
        {topic === "ai-systems" && (
          <>
            <path
              d="M79 104 163 59l86 36M163 59l55-39M163 59l-8 70"
              opacity=".45"
            />
            <path
              d="m74 73 31 17v35l-31-18-31 18V90Z"
              fill={`url(#${id}-glass)`}
            />
            <path d="m43 90 31 17 31-17M74 107v35" opacity=".35" />
            <path
              d="m163 29 33 18v39l-33 18-33-18V47Z"
              fill={`url(#${id}-glass)`}
            />
            <path d="m130 47 33 19 33-19M163 66v38" />
            <rect
              x="221"
              y="68"
              width="70"
              height="54"
              rx="12"
              fill={`url(#${id}-glass)`}
            />
            <circle cx="243" cy="90" r="4" />
            <circle cx="269" cy="90" r="4" />
            <path d="M245 106h22M256 68V54" />
            <circle cx="256" cy="50" r="3" />
            <circle
              cx="218"
              cy="20"
              r="7"
              fill="currentColor"
              fillOpacity=".3"
            />
            <path d="M119 15h94v119h-94" strokeDasharray="3 6" opacity=".4" />
          </>
        )}
        {topic === "sql-analysis" && (
          <>
            <rect
              x="49"
              y="23"
              width="115"
              height="96"
              rx="7"
              fill={`url(#${id}-glass)`}
            />
            <path
              d="M49 46h115M49 70h115M49 94h115M82 46v73M126 46v73"
              opacity=".6"
            />
            <rect
              x="208"
              y="43"
              width="104"
              height="87"
              rx="7"
              fill={`url(#${id}-glass)`}
            />
            <path
              d="M208 64h104M208 86h104M208 108h104M241 64v66M278 64v66"
              opacity=".6"
            />
            <path
              d="M164 58h18a10 10 0 0 1 10 10v22a9 9 0 0 0 9 9h7"
              strokeWidth="2"
            />
            <circle cx="163" cy="58" r="4" fill="currentColor" />
            <circle cx="208" cy="99" r="4" fill="currentColor" />
            <path d="m61 34 4 4 8-8M220 54h22" strokeWidth="2" />
          </>
        )}
        {topic === "quant-research" && (
          <>
            <path
              d="M48 21v103h263M48 49h263M48 75h263M48 101h263M101 21v103M154 21v103M207 21v103M260 21v103"
              opacity=".2"
            />
            <path
              d="m50 110 26-9 22 5 25-28 26 10 27-28 25 5 25-30 26 6 27-24 28 7"
              strokeWidth="2.8"
            />
            <path
              d="m50 115 27-3 24 4 24-15 25 6 27-17 24 8 26-17 25 5 28-16 27 8"
              strokeDasharray="5 5"
              strokeWidth="1.7"
              opacity=".6"
            />
            <circle cx="226" cy="35" r="6" fill="currentColor" />
            <path d="M226 18v114" strokeDasharray="2 5" opacity=".6" />
          </>
        )}
        {topic === "investment-research" && (
          <>
            <path d="M45 123h274" opacity=".35" />
            {[0, 1, 2, 3, 4].map((n) => (
              <rect
                key={n}
                x={62 + n * 45}
                y={102 - n * 15}
                width="27"
                height={21 + n * 15}
                rx="3"
                fill={`url(#${id}-glass)`}
              />
            ))}
            <path d="M76 72c34-32 117-55 196-49" strokeWidth="1.7" />
            <path d="m261 14 12 9-12 8" />
            <circle cx="77" cy="61" r="23" fill="#172237" />
            <path
              d="M77 44v34M85 49H74a7 7 0 0 0 0 14h6a7 7 0 0 1 0 14H68"
              opacity=".9"
            />
          </>
        )}
        {topic === "customer-discovery" && (
          <>
            <path
              d="M64 24h98a8 8 0 0 1 8 8v42a8 8 0 0 1-8 8h-58L85 98V82H64a8 8 0 0 1-8-8V32a8 8 0 0 1 8-8Z"
              fill={`url(#${id}-glass)`}
            />
            <path d="M77 45h72M77 60h47" opacity=".6" />
            <rect
              x="194"
              y="38"
              width="95"
              height="94"
              rx="8"
              fill={`url(#${id}-glass)`}
            />
            <path d="M224 60h46M224 84h39M224 108h32M207 59l4 4 7-9M207 83l4 4 7-9" />
            <circle cx="212" cy="108" r="4" />
            <path d="M169 66h23" strokeDasharray="3 4" />
          </>
        )}
        {topic === "marketing-growth" && (
          <>
            <path d="M56 121h251M56 87h251M56 53h251" opacity=".16" />
            <rect
              x="88"
              y="71"
              width="46"
              height="50"
              rx="4"
              fill={`url(#${id}-glass)`}
            />
            <rect
              x="172"
              y="31"
              width="46"
              height="90"
              rx="4"
              fill={`url(#${id}-glass)`}
            />
            <path d="M73 71h170" strokeDasharray="4 5" opacity=".6" />
            <path d="M252 31v40M246 31h12M246 71h12" strokeWidth="2" />
            <path d="m271 57 10-11 10 11M281 46v23" strokeWidth="2" />
            <path d="M100 93h22M111 82v22M183 93h22M194 82v22" opacity=".5" />
          </>
        )}
        {topic === "user-research" && (
          <>
            <rect
              x="65"
              y="21"
              width="110"
              height="112"
              rx="8"
              fill={`url(#${id}-glass)`}
            />
            <path d="M85 44h70M85 62h57M85 80h66M85 98h43" opacity=".5" />
            <circle cx="211" cy="68" r="41" fill="#192a3a" />
            <circle cx="211" cy="68" r="31" fill={`url(#${id}-glass)`} />
            <path d="m242 99 39 34" strokeWidth="9" />
            <circle cx="211" cy="58" r="9" />
            <path d="M194 84a17 17 0 0 1 34 0" />
          </>
        )}
        {topic === "collaboration" && (
          <>
            <circle cx="140" cy="76" r="48" fill={`url(#${id}-glass)`} />
            <circle cx="215" cy="76" r="48" fill={`url(#${id}-glass)`} />
            <path
              d="M178 46c-13 16-13 43 0 60 13-17 13-44 0-60Z"
              fill="currentColor"
              fillOpacity=".3"
            />
            <path d="m125 77 12 12 18-27M201 77l12 12 18-27" strokeWidth="2" />
            <path d="M58 76h27M271 76h29" opacity=".5" />
            <circle cx="52" cy="76" r="4" />
            <circle cx="306" cy="76" r="4" />
          </>
        )}
      </g>
    </svg>
  );
}

export function NebulaArtwork() {
  const id = useId().replaceAll(":", "");
  return (
    <svg viewBox="0 0 500 260" className="home-nebula-art" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-cloud`}>
          <stop stopColor="#aa95f9" stopOpacity=".32" />
          <stop offset=".45" stopColor="#5688ce" stopOpacity=".13" />
          <stop offset="1" stopColor="#5573c2" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse
        cx="280"
        cy="134"
        rx="210"
        ry="118"
        fill={`url(#${id}-cloud)`}
        transform="rotate(-16 280 134)"
      />
      <ellipse
        cx="291"
        cy="137"
        rx="163"
        ry="70"
        fill="none"
        stroke="#7a8fbb"
        strokeOpacity=".2"
        transform="rotate(-23 291 137)"
      />
      {Array.from({ length: 132 }, (_, i) => {
        const angle = i * 2.39996,
          radius = Math.sqrt((i + 1) / 132);
        const x = 280 + Math.cos(angle) * radius * 207,
          y = 129 + Math.sin(angle) * radius * 110;
        return (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={i % 17 === 0 ? 2.2 : 0.55 + (i % 3) * 0.25}
            fill={i % 3 === 0 ? "#c8baff" : "#a9d8ff"}
            opacity={0.18 + (i % 7) * 0.09}
          />
        );
      })}
      <g stroke="#b0c5f2" strokeOpacity=".34" fill="#b9d7ff">
        <path
          d="m181 106 62-39 80 29 45 58-97 38-78-34 50-91M193 158l130-62-52 96-28-125M181 106l90 86"
          fill="none"
        />
        {[
          [181, 106],
          [243, 67],
          [323, 96],
          [368, 154],
          [271, 192],
          [193, 158],
        ].map(([x, y], i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="10" fillOpacity=".08" strokeOpacity=".2" />
            <circle cx={x} cy={y} r={i === 2 ? 4 : 2.7} stroke="none" />
          </g>
        ))}
      </g>
    </svg>
  );
}
