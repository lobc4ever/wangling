import { Part, Ink, turn } from '../assets/Atlas/Ink'
import { Lens } from '../assets/Atlas/Stage'

const vertex = `
attribute vec3 position;
attribute vec4 color;
uniform vec3 at,size,focus;
uniform vec4 spin,eye;
uniform vec2 frame;
varying vec3 grain;
varying float value;
vec3 rotate(vec4 q,vec3 a){return a+2.*cross(q.xyz,cross(q.xyz,a)+q.w*a);}
void main(){
    grain=position*size;
    value=color.x;
    vec3 p=rotate(eye,rotate(spin,grain)+at-focus);
    gl_Position=vec4(p.xy*frame,-p.z*.024,1.);
}`
const fragment = `
precision highp float;
varying vec3 grain;
varying float value;
float hash(vec2 v){
    vec3 q=fract(v.xyx*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
}
float wash(vec2 p) {
    vec2 f=fract(p);
    f=f*f*(3.-2.*f);
    vec2 i=floor(p);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
}
void main(){
    vec2 uv=vec2(grain.x+grain.z*.76,grain.y+grain.z*.31);
    float ink=wash(uv*35.)*.32+wash(uv*117.)*.26+wash(uv*vec2(270.,19.))*.24+hash(gl_FragCoord.xy)*.18;
    float v=clamp(value+(ink-.5)*(.23+.21*value),.036,1.);
    gl_FragColor=vec4(v*.975,v*.98+.008,v*.954+.018,1.);
}`

export function painter(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true })
  if (!gl) throw Error('需要支持 WebGL 的浏览器')
  const program = gl.createProgram()!
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const stage = gl.createShader(type)!
    gl.shaderSource(stage, src)
    gl.compileShader(stage)
    if (!gl.getShaderParameter(stage, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(stage) || 'shader')
    gl.attachShader(program, stage)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) || 'program')
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  const uniforms = (name: string) => gl.getUniformLocation(program, name)
  const [at, size, spin, eye, focus, frame] = ['at', 'size', 'spin', 'eye', 'focus', 'frame'].map(uniforms)
  const position = gl.getAttribLocation(program, 'position'),
    color = gl.getAttribLocation(program, 'color')
  gl.enableVertexAttribArray(position)
  gl.enableVertexAttribArray(color)
  const cache = new Map<Ink, WebGLBuffer[]>()
  function upload(m: Ink) {
    const buffers = [m.positions, m.colors, m.indices].map((a, i) => {
      const b = gl!.createBuffer()!,
        target = i === 2 ? gl!.ELEMENT_ARRAY_BUFFER : gl!.ARRAY_BUFFER
      gl!.bindBuffer(target, b)
      gl!.bufferData(target, i === 2 ? new Uint16Array(a) : new Float32Array(a), gl!.STATIC_DRAW)
      return b
    })
    cache.set(m, buffers)
    return buffers
  }
  return (list: Part[], l: Lens) => {
    const w = canvas.width,
      h = canvas.height
    gl.viewport(0, 0, w, h)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.uniform2f(frame, (2 * h) / (w * l.span), 2 / l.span)
    gl.uniform3fv(focus, l.focus)
    const [x, y, z, r] = turn(-l.pitch, l.yaw)
    gl.uniform4f(eye, -x, -y, -z, r)
    for (const { mesh, transform } of list) {
      const [p, c, i] = cache.get(mesh) || upload(mesh)
      gl.uniform3fv(at, transform.p)
      gl.uniform3fv(size, transform.s)
      gl.uniform4fv(spin, transform.q)
      gl.bindBuffer(gl.ARRAY_BUFFER, p)
      gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 0, 0)
      gl.bindBuffer(gl.ARRAY_BUFFER, c)
      gl.vertexAttribPointer(color, 4, gl.FLOAT, false, 0, 0)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i)
      gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0)
    }
  }
}
