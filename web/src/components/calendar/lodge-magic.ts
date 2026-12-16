import * as T from "three";

// Both flasks share a mesh with the counter. Use the local glass profiles so
// the moving meniscus, bubbles, and reflections stay inside each vessel.
export function potionGlass(material: T.MeshStandardMaterial) {
  const time = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.brewTime = time;
    shader.vertexShader =
      "varying vec3 flaskPos;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nflaskPos=position;");
    shader.fragmentShader =
      "varying vec3 flaskPos; uniform float brewTime;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
      vec3 p=flaskPos;
      float small=step(.182,p.x);
      vec3 center=mix(vec3(.06,.578,.027),vec3(.259,.518,.049),small);
      vec3 radii=mix(vec3(.115,.113,.115),vec3(.071,.058,.071),small);
      vec3 q=(p-center)/radii;
      if(p.y>.46 && length(q.xz)<1.06 && (p.y>.495 || diffuseColor.b>diffuseColor.r*.86) && (q.y<.86 || max(diffuseColor.g,diffuseColor.b)>.09)){
        float t=brewTime+small*2.5;
        float edge=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
        float h=.04+.052*sin(q.x*3.4+t*2.3)+.036*cos(4.*q.z-1.72*t)+.09*pow(abs(q.x),5.);
        float liquid=1.-smoothstep(h-.035,h+.035,q.y);
        float rim=1.-smoothstep(.012,.06,abs(q.y-h));
        vec3 dye=mix(vec3(.53,.018,1.),vec3(.005,.85,.89),small);
        float ripple=.5+.5*sin(11.*q.x+4.*sin(4.*q.y+t)+t);
        vec3 body=dye*(.23+.38*ripple*.35+.48*pow(max(0.,-q.y),2.));
        vec3 glass=vec3(.026,.011,.027)+outgoingLight*.22+dye*.048;
        vec3 color=mix(glass,body,liquid)+edge*dye*.39+rim*(dye+.32);
        for(int j=0;j<12;j++){
          float id=float(j);
          float f=fract(t*(.33+.13*sin(id))+id*.618);
          vec2 pos=vec2((.71*sin(id*9.)+.047*cos(t*3.+id))*sqrt(f+.19),mix(-.92,h,f));
          float d=length(q.xy-pos);
          float r=(.045+.019*sin(id*14.))*sin(f*3.14);
          color+=vec3(.71,.8,1.)*(1.-smoothstep(.002,.018,abs(d-r)))*liquid*.75;
        }
        float shine=1.-smoothstep(.015,.095,abs(q.x+.52-.14*q.y));
        color+=vec3(1.,.78,.85)*(shine*.77*smoothstep(-.45,.63,q.y)+.51*edge);
        color+=vec3(.89,.93,1.)*(1.-smoothstep(.035,.12,length(q.xy-vec2(.52,.36))));
        fairyGlass=1.;
        outgoingLight=color;
      }
      #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => "lodge-liquid";
  return time;
}

export const fairyColors = ["#48faff", "#ffbf42", "#ff64ee", "#fffffb"];
export const notices = [-338, -45, 248];

// Each light stores a world-space center and radiant strength. Use the shaded
// fragment's actual position, including skinning, so light follows moving surfaces.
export function fairyLighting(lights: T.Vector4[]) {
  const colors = fairyColors.map((color) => new T.Color(color));
  return (shader: T.WebGLProgramParametersWithUniforms) => {
    shader.uniforms.fairyLights = { value: lights };
    shader.uniforms.fairyTints = { value: colors };
    shader.fragmentShader =
      "uniform vec4 fairyLights[4]; uniform vec3 fairyTints[4];\n" +
      shader.fragmentShader
        .replace(
          "#include <clipping_planes_fragment>",
          `
        #include <clipping_planes_fragment>
        float fairyGlass=0.;
        vec3 cornea=vec3(0.);
      `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
        vec3 glints=vec3(0.);
        vec3 viewDir=normalize(vViewPosition);
        vec3 spill = vec3(0.);
        for(int j=0; j<4; j++){
          vec3 toLight = (viewMatrix * vec4(fairyLights[j].xyz,1.)).xyz + vViewPosition;
          float d2 = dot(toLight,toLight);
          // A finite source radius softens close passes and prevents hot pinpoints.
          float facing = dot(normal,toLight) * inversesqrt(d2 + 32.*32.);
          float wrap = saturate(.54 + .55*facing);
          float fade = 1. - smoothstep(180.*180., 410.*410., d2);
          float falloff = 1.55 * fade / (1. + d2 / (98.*98.));
          if ((fairyGlass>0. || cornea.z>0.) && d2<330.*330.) {
            vec3 incoming=toLight*inversesqrt(max(d2,.001));
            vec3 halfDir=normalize(incoming+viewDir);
            float closeBy=1.-smoothstep(75.,330.,sqrt(d2));
            vec3 tint=mix(fairyTints[j],vec3(1.),.14)*fairyLights[j].w*closeBy;
            if(fairyGlass>0.){
              float alignment=saturate(dot(normal,halfDir));
              float lobes=.62*pow(alignment,156.)+.105*pow(alignment,26.);
              glints+=tint*fairyGlass*lobes*smoothstep(0.,.28,dot(normal,incoming));
            }
            if(cornea.z>0.){
              // The painted eye is nearly flat. Project the half-vector onto a
              // curved cornea and keep the catchlight inside the open eyelid.
              vec2 offset=cornea.xy-(halfDir.xy-viewDir.xy)*.94;
              float spot2=dot(offset,offset);
              glints+=tint*cornea.z*(.73*exp(-spot2*52.)+.12*exp(-spot2*10.))
                *smoothstep(-.45,.04,dot(viewDir,incoming));
            }
          }
          spill += fairyTints[j] * fairyLights[j].w * wrap * wrap * falloff;
        }
        vec3 dye = max(diffuseColor.rgb, vec3(0.));
        vec3 bounced = spill * (.65*dye + .25*sqrt(dye) + .038);
        outgoingLight += glints + bounced / (1. + 1.25*bounced);
        #include <opaque_fragment>`,
        );
  };
}

export function enchantedBoard(map: T.Texture) {
  const material = new T.MeshLambertMaterial({ map, color: 0xfff6ff });
  const strength = new T.Vector4(0, 0, 0, 0);
  const burst = new T.Vector4(0, 0, 0, 0);
  const clock = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.noticeGlow = { value: strength };
    shader.uniforms.noticePulse = { value: burst };
    shader.uniforms.noticeTime = clock;
    shader.uniforms.fairyColors = { value: fairyColors.slice(0, 3).map((c) => new T.Color(c)) };
    shader.fragmentShader =
      `
      uniform vec4 noticeGlow, noticePulse;
      uniform vec3 fairyColors[3];
      uniform float noticeTime;
    ` +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
      for(int i=0;i<3;i++){
        vec2 d=(vMapUv-vec2(.198+float(i)*.302,.533))*vec2(970.,728.);
        vec2 box=abs(d)-vec2(130.,157.);
        float edge=length(max(box,0.))+min(max(box.x,box.y),0.);
        float a=abs(edge+3.*sin(.08*d.y+noticeTime*2.)+1.5*sin(.14*d.x));
        float wave=.68+.32*sin(.039*d.x+.024*d.y-noticeTime*4.);
        float border=exp(-a*.146)*(.32+.63*wave)+.11*exp(-a*.025);
        float emblem=length(d-vec2(0.,132.));
        float shine=exp(-emblem*.028);
        float pulse=noticePulse[i];
        float sweep=pulse*exp(-abs(emblem-320.*(1.-pulse))*.036);
        outgoingLight+=fairyColors[i]*(noticeGlow[i]*(border+.48*shine)+sweep+.67*pulse*border);
      }
      #include <opaque_fragment>`,
      );
  };
  function lightNight(paper: T.MeshLambertMaterial) {
    paper.onBeforeCompile = (shader) => {
      shader.uniforms.noticeGlow = { value: strength };
      shader.uniforms.noticePulse = { value: burst };
      shader.uniforms.noticeTime = clock;
      shader.fragmentShader =
        "uniform vec4 noticeGlow, noticePulse; uniform float noticeTime;\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
          vec2 d=(vMapUv-.5)*vec2(842.,148.);
          vec2 box=abs(d)-vec2(413.,67.);
          float edge=length(max(box,0.))+min(max(box.x,box.y),0.);
          float a=abs(edge+2.*sin(.08*d.y+noticeTime*2.)+1.5*sin(.14*d.x));
          float wave=.68+.32*sin(.039*d.x+.024*d.y-noticeTime*4.);
          float border=exp(-a*.146)*(.32+.63*wave)+.11*exp(-a*.025);
          float emblem=length(d-vec2(-337.,0.));
          float pulse=noticePulse.w;
          float sweep=pulse*exp(-abs(emblem-820.*(1.-pulse))*.036);
          outgoingLight+=vec3(1.,.96,.86)*(noticeGlow.w*(border+.48*exp(-emblem*.028))+sweep+.67*pulse*border);
          #include <opaque_fragment>`,
        );
    };
  }
  return { material, strength, burst, clock, lightNight };
}
