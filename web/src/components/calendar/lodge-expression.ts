import * as T from "three";

// Work in the clerk's rest coordinates so the highlights follow the head and
// eyelids through skinning. The existing texture supplies the lashes and brows.
export function expression(material: T.MeshStandardMaterial) {
  const time = { value: 0 };
  const folds = [new T.Vector3(), new T.Vector3()];
  const gaze = new T.Vector2();
  const expression = new T.Vector3();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.innerFold = { value: folds };
    shader.uniforms.clerkTime = time;
    shader.uniforms.clerkGaze = { value: gaze };
    shader.uniforms.clerkMood = { value: expression };
    shader.vertexShader =
      "varying vec3 rest;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nrest = position;");
    shader.fragmentShader =
      `
      varying vec3 rest;
      uniform vec3 innerFold[2];
      uniform float clerkTime;
      uniform vec2 clerkGaze;
      uniform vec3 clerkMood;
      // A tilted spiral under the pendant glass. Keep stars broad enough
      // to fade smoothly even when the gem is only a few pixels across.
      vec3 pendantSky(vec2 p, float t) {
        vec2 q = mat2(.866,-.5,.5,.866)*p;
        q.y *= 1.63;
        float r = length(q);
        float arm = .5+.5*cos(2.*atan(q.y,q.x+.0001)+7.5*r-.37*t);
        float haze = exp(-2.2*r*r);
        vec3 sky = mix(vec3(.012,.005,.047),vec3(.098,.019,.21),1.-smoothstep(.25,1.,length(p)));
        sky += mix(vec3(.16,.043,.39),vec3(.09,.28,.53),smoothstep(-.6,.6,q.x))
          * haze * (.26 + 1.5*arm*arm);
        sky += vec3(.86,.58,.88)*exp(-r*r*27.);
        for(int i=0;i<7;i++){
          float id=float(i);
          float angle=2.4*id+.065*t;
          vec2 delta=p-(.35+.071*id)*vec2(cos(angle),sin(angle));
          float twinkle=pow(.5+.5*sin(3.7*id+t*(1.58+.16*id)),5.);
          float pin=exp(-dot(delta,delta)*105.);
          vec2 rays=exp(-abs(delta)*vec2(12.,28.));
          sky+=vec3(.92,.82,1.)*(pin*(.18+.69*twinkle)+.34*twinkle*rays.x*rays.y);
        }
        return sky;
      }
      float spot(vec2 p, vec2 center, float radius) {
        return 1.0 - smoothstep(radius*.48, radius, length(p-center));
      }
    ` +
      shader.fragmentShader
        .replace(
          "#include <emissivemap_fragment>",
          `
        #include <emissivemap_fragment>
        // Mask by the jewel pigment as well as position to preserve the gold bezel.
        if(rest.z>.042 && abs(rest.x)<.011 && abs(rest.y-.8125)<.009){
          vec2 gem=(rest.xy-vec2(.001,.8125))/vec2(.0078,.0071);
          float crystal=smoothstep(.11,.42,diffuseColor.b-diffuseColor.g);
          vec2 parallax=vec2(normal.x,normal.y)*.085;
          totalEmissiveRadiance+=crystal*pendantSky(gem+parallax,clerkTime);
          diffuseColor.rgb*=1.-.94*crystal;
          fairyGlass=crystal;
        }
        // Work in the two tilted glass windows of the belt model. Dye in
        // the source texture masks the liquid away from straps and caps.
        if(rest.z>.075 && rest.y>.58 && rest.y<.633 && rest.x<-.009 && rest.x>-.071){
          vec2 p=rest.xy*1000.;
          float second=step(-42.,p.x-.30*(p.y-608.));
          vec2 d=p-mix(vec2(-54.,611.),vec2(-30.,605.),second);
          vec2 v=vec2(.956*d.x-.294*d.y,.294*d.x+.956*d.y)/vec2(9.5,10.7);
          float glass=smoothstep(.13,.42,diffuseColor.b-diffuseColor.g)*
            (1.-smoothstep(.97,1.17,abs(v.y)));
          float t=clerkTime+second*1.64;
          float level=.31-.25*v.x+.092*sin(t*2.3+v.x*2.)+.046*sin(4.5*t-v.x*3.);
          float filled=1.-smoothstep(level-.045,level+.045,v.y);
          float surface=1.-smoothstep(.0,.099,abs(v.y-level));
          float shine=1.-smoothstep(.025,.145,abs(v.x+.54+.035*sin(t*2.)));
          vec3 dye=mix(vec3(.39,.005,.98),vec3(.89,.008,.64),second);
          vec3 liquid=dye*(.22+.43*(1.-smoothstep(-.9,.5,v.y)));
          vec3 light=mix(vec3(.016,.001,.038),liquid,filled);
          light+=vec3(1.,.47,1.)*(surface*.92+shine*.54);
          for(int j=0;j<5;j++){
            float id=float(j);
            float u=fract(t*(.52+.057*id)+id*.37);
            vec2 bubble=vec2(.62*sin(7.*id+u*2.1),mix(-1.,level,u));
            light+=vec3(1.,.65,1.)*spot(v,bubble,.085+.036*sin(id))*sin(u*3.14159);
          }
          fairyGlass=glass*.72;
          totalEmissiveRadiance+=glass*light;
          diffuseColor.rgb*=1.-.89*glass;
        }
      `,
        )
        .replace(
          "#include <color_fragment>",
          `
      vec3 paintedSkin = diffuseColor.rgb;
      if (rest.z > .038 && rest.y > .85 && abs(rest.x) < .055) {
        vec2 p = rest.xy*1000.;
        float side = sign(p.x);
        vec2 e = p - (side < 0. ? vec2(-23.6,907.2) : vec2(21.,910.2));
        e.y -= e.x*(.058+.048*side);
        vec3 tint = diffuseColor.rgb;
        float teal = smoothstep(.015,.115,tint.g-tint.r);
        float inside = 1.-smoothstep(.80,1.04,length(e/vec2(11.,6.25)));
        float eye = max(inside,teal)*(1.-smoothstep(12.,15.,abs(e.x)))
                  *(1.-smoothstep(6.2,8.,abs(e.y)))*smoothstep(.01,.11,tint.g+tint.b);
        if(eye > 0.) {
          vec2 iris = (e-clerkGaze)/vec2(7.12,7.52);
          float r=length(iris);
          cornea=vec3(iris+clerkGaze*.065,eye*(1.-clerkMood.x)*(1.-smoothstep(.85,1.,r)));
          float angle=atan(iris.y,iris.x);
          float fiber=.5+.25*sin(47.*angle+12.*r)+.25*sin(73.*angle-7.*r);
          vec3 blue=mix(vec3(.016,.06,.17),vec3(.055,.65,.68),smoothstep(.72,1.8,1.1-iris.y));
          blue*=.78+.36*fiber;
          blue=mix(blue,vec3(.012,.012,.06),smoothstep(.70,.98,r));
          blue=mix(vec3(.005,.004,.024),blue,smoothstep(.35+clerkMood.z,.43+clerkMood.z,r));
          blue+=vec3(.08,.38,.36)*spot(iris,vec2(.06,-.62),.26);
          vec3 white=vec3(.75,.61,.70)*(1.-.42*smoothstep(0.,6.,e.y));
          vec3 painted=mix(blue,white,smoothstep(.96,1.05,r));
          painted+=vec3(1.47,1.38,1.29)*spot(iris,vec2(-.32,.32)-clerkGaze*.065,.235);
          painted+=vec3(.9,1.,1.1)*spot(iris,vec2(.41,-.24),.113);
          paintedSkin=mix(paintedSkin,painted,eye*(1.-clerkMood.x));
        }
        vec2 lip = vec2(p.x-.3,p.y-879.1);
        lip.y-=.086*lip.x+.016*lip.x*lip.x;
        float span=1.-smoothstep(8.,14.,abs(lip.x));
        float upper = 1.9 + .82*exp(-pow(abs(abs(lip.x)-2.7)*.56,2.));
        float lower = 3.6 + clerkMood.y;
        float shape=length(vec2(lip.x/13.,lip.y/(lip.y>0.?upper:lower)));
        float coral=1.-smoothstep(.53,1.36,shape);
        paintedSkin=mix(paintedSkin,vec3(.74,.047,.105),coral*.55);
        float seam=(1.-smoothstep(.18,.96+clerkMood.y*.52,abs(lip.y)))*span;
        paintedSkin=mix(paintedSkin,vec3(.146,.009,.038),seam*.9);
        paintedSkin+=vec3(.54,.25,.26)*spot(lip*vec2(.45,1.),vec2(-.6,-2.),1.);
        paintedSkin+=vec3(.092,.002,.015)*spot(vec2(abs(p.x),p.y),vec2(26.,897.),12.);
      }
      // The shadow deepens only on the compressed side of a bent elbow.
      if(abs(rest.x)>.09 && abs(rest.y-.678)<.042){
        vec3 section=rest-vec3(.133*sign(rest.x),.678,.019);
        vec3 axis=vec3(.48*sign(rest.x),-.867,.13);
        float along=dot(section,axis);
        vec3 radial=section-axis*along;
        float inset=dot(radial,rest.x<0.?innerFold[0]:innerFold[1]);
        float shade=smoothstep(.002,.016,inset)*(1.-smoothstep(.017,.023,length(radial)));
        float crease=abs(along+.002+radial.z*.18);
        paintedSkin*=1.-shade*vec3(.30,.42,.38)*(.58*exp(-crease*350.)+.42*exp(-crease*76.));
      }
      diffuseColor.rgb=paintedSkin;
      #include <color_fragment>
    `,
        );
  };
  return { folds, gaze, expression, time };
}
