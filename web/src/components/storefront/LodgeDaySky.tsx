/** A cut-paper valley. One path per tree line keeps the scene cheap on phones. */
function treeline(count: number, height: number, base: number, tilt: number) {
  let path = "M-15 400";
  for (let i = 0; i < count; i++) {
    const x = Math.round((i / (count - 1)) * 1440);
    const y = Math.round(
      base + tilt * (x / 1440 - 0.5) + 23 * Math.sin(x / 239 + base) + 6 * Math.cos(x / 85),
    );
    const h = Math.round(height * (0.45 + (0.55 * ((i * 71 + 33) % 101)) / 101));
    const w = Math.round(1100 / count);
    const tip = Math.round(w * 0.71);
    const notch = Math.round(w * 0.31);
    path += `L${x - w} ${y} l${tip - notch} ${-Math.round(h * 0.44)} h${-notch} l${tip} ${-Math.round(h * 0.56)} l${tip} ${Math.round(h * 0.56)} h${-notch} L${x + w} ${y}`;
  }
  return path + "L1455 400Z";
}

const farPines = treeline(144, 46, 120, 80);
const midPines = treeline(92, 62, 190, -126);
const nearPines = treeline(57, 114, 310, 185);

export function LodgeDaySky() {
  return (
    <div className="lodge-day-sky" aria-hidden="true">
      <div className="lodge-sun" />
      <svg className="lodge-clouds" viewBox="0 0 1440 360" preserveAspectRatio="none">
        <path
          fill="#fffdf4"
          opacity=".55"
          d="M-90 180Q-2 133 81 151Q112 118 154 141Q218 135 249 168L422 184ZM900 90Q998 78 1021 69Q1045 51 1090 64Q1146 13 1212 63Q1290 70 1333 85ZM1090 203Q1200 179 1250 181Q1300 142 1343 171Q1380 112 1500 151V206Z"
        />
        <path
          fill="#fff9eb"
          opacity=".72"
          d="M46 256Q151 245 203 237Q240 217 286 229Q372 220 414 239L501 247ZM1025 118L1161 108L1282 115L1357 121Z"
        />
      </svg>
      <svg className="lodge-ridges" viewBox="0 0 1440 540" preserveAspectRatio="none">
        <path
          fill="#96b5bf"
          d="M0 128L82 92L120 105L211 30L282 90L303 84L401 181L492 132L685 195L823 153L871 164L1001 75L1055 105L1166 21L1225 73L1254 65L1321 114L1385 54L1440 87V540H0Z"
        />
        <path
          fill="#c4d5cc"
          d="M26 163L211 30L187 90L154 112L146 151L282 90L303 84L248 151L130 204ZM886 195L1001 75L983 114L932 164L1166 21L1123 101L1102 105L1040 168L1254 65L1191 164L1385 54L1376 131Z"
        />
        <path
          fill="#fcf6e6"
          d="M119 106L211 30L282 90L303 84L344 125L287 103L272 109L226 71L242 110L207 70L173 102L177 83ZM951 110L1001 75L1046 102L1000 92L980 106L981 98ZM1046 112L1166 21L1225 73L1254 65L1280 86L1253 81L1224 91L1178 59L1200 105L1157 64L1120 112L1131 82L1100 99ZM1341 96L1385 54L1440 87V103L1390 71Z"
        />
        <path
          fill="#739ba7"
          d="M0 135L48 117L107 171L166 145L235 180L293 170L447 217L652 263L710 244L761 252L965 180L1072 198L1240 146L1273 162L1440 97V540H0Z"
        />
        <path fill="#517f88" d="M0 175Q192 201 332 249T716 281Q1053 246 1185 210T1440 182V540H0Z" />
      </svg>
      <svg className="lodge-woods" viewBox="0 0 1440 400" preserveAspectRatio="none">
        <path fill="#477878" d={farPines} />
        <path fill="#2d6065" d={midPines} />
        <path fill="#8da672" d="M0 232Q318 227 545 252Q789 287 976 225C1004 213 1019 216 1070 216Q1180 219 1250 192T1440 156V400H0Z" />
        <path
          fill="#d7ba76"
          d="M1058 230C1061 245 1130 245 1060 260C920 287 1038 327 1036 351Q1036 375 908 409H1150C1260 320 939 302 1072 269C1167 245 1082 243 1073 230Z"
        />
        <path fill="#254e50" d={nearPines} />
      </svg>
      <svg className="lodge-day-cabin" viewBox="0 0 152 92">
        <path fill="#47634c" d="M7 83Q48 78 151 80L130 85H50L45 82H29L26 85Z" />
        <path fill="#d7ba76" d="M29 82H45L49 86H26Z" />
        <path fill="#72513e" d="M98 11H109V38H98Z" />
        <path fill="#9b5736" d="M16 47L49 11L86 47V82H16Z" />
        <path fill="#673d32" d="M86 47H136V82H86Z" />
        <path fill="#384851" d="M49 11H105L145 49H84Z" />
        <path stroke="#f5b873" strokeWidth="5" fill="none" d="M8 50L49 10L87 49H144" />
        <path fill="#362d2e" d="M29 56H45V82H29ZM55 54H75V72H55ZM95 54H123V72H95Z" />
        <path fill="#ffd28b" d="M57 56H64V70H57ZM66 56H73V70H66ZM97 56H108V70H97ZM110 56H121V70H110Z" />
      </svg>
      <svg
        className="lodge-birds"
        viewBox="0 0 150 74"
        fill="none"
        stroke="#355768"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <path d="M5 37Q18 33 24 43Q27 31 42 28M88 17Q97 15 104 22Q108 13 116 11M61 56Q70 54 75 61Q77 52 87 50" />
      </svg>
    </div>
  );
}
