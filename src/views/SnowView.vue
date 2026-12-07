<script setup lang="ts">
import { OrbitControls } from '@tresjs/cientos'
import { TresCanvas, type TresRendererSetupContext } from '@tresjs/core'
import { AgXToneMapping } from 'three'
import { WebGPURenderer } from 'three/webgpu'
import { toValue } from 'vue'
import SlideOut from '../components/ui/slide-out.vue'
import TheExperience from '../components/demos/snow/index.vue'

const createRenderer = (ctx: TresRendererSetupContext) =>
  new WebGPURenderer({
    canvas: toValue(ctx.canvas),
    alpha: true,
    antialias: true
  })

// Models are fitted to 4 m and float centred on the origin.
const lookAt: [number, number, number] = [0, 0, 0]
</script>

<template>
  <!-- AgX keeps bright snow white instead of letting it clip to flat or skew yellow. -->
  <TresCanvas
    window-size
    shadows
    clear-color="#c3ccd6"
    :tone-mapping="AgXToneMapping"
    :renderer="createRenderer"
  >
    <!-- A close near plane, so coming in close to the snow doesn't slice through it. -->
    <TresPerspectiveCamera
      :position="[5.5, 3, 8]"
      :fov="40"
      :near="0.02"
      :far="200"
      :look-at="lookAt"
    />
    <OrbitControls :target="lookAt" enable-damping :min-distance="1" :max-distance="40" />

    <Suspense>
      <TheExperience />
    </Suspense>
  </TresCanvas>

  <SlideOut title="Snow">
    <h3>About</h3>
    <p>
      Fresh snow settling on any 3D model. It is a real body of snow, not a texture: built the
      way Blender's Real Snow add-on builds it, from blobs scattered over every face that can
      hold snow and melted into one mesh. Each blob sits on the surface, half sunk into the
      model, so the snow is always attached and its rims round over edges.
    </p>
    <p>
      It starts on a torus. Choose your own <code>.glb</code> / <code>.gltf</code> from the
      Model section of the panel, or drop it on the page (Y-up, as glTF already is).
    </p>
    <p>
      The snow is built on the GPU, so it follows the sliders live — and nothing is rebuilt
      while nothing changes. It needs a browser with WebGPU.
    </p>

    <h3>How it works</h3>
    <ul>
      <li>
        <strong>Where flakes land.</strong> The model is drawn once from the sky, along the
        direction the snow falls; a point that sits below the first surface hit is sheltered.
        Several samples give a soft shelter edge, and tilting the fall with the wind piles snow
        on windward faces. (Real Snow has no such test; this is Fearing's.)
      </li>
      <li>
        <strong>Where it stays.</strong> Snow holds only below its angle of repose; steeper
        slopes shed it, with a soft fade in between.
      </li>
      <li>
        <strong>Wind.</strong> Behind anything the wind has to climb over, snow piles up; on
        exposed crests it is scoured away (Winstral's upwind-slope index). On flat tops just
        before a downwind drop, snow is carried out over the edge into a cornice.
      </li>
      <li>
        <strong>The body.</strong> Blobs are scattered over the faces that hold snow, as many
        per square metre as the depth calls for, each sized by the wind, noise and lumpiness.
        A compute pass sums their soft fields into a grid and Surface Nets, also in compute,
        turns it into the mesh.
      </li>
      <li>
        <strong>On the model.</strong> Faces too steep to hold a layer, and walls the slanted
        snow is driven against, catch a speckled powder. Just below the snow the model is
        darker and glossier, wet where it melts.
      </li>
      <li>
        <strong>How it looks.</strong> A rough dielectric with ice's refractive index, a
        blue-tinted translucency, a world-space grain bump, and glints from randomly oriented
        ice crystals that twinkle as you move.
      </li>
    </ul>

    <h3>References</h3>
    <ul>
      <li>Paul Fearing, “Computer Modelling of Fallen Snow”, SIGGRAPH 2000.</li>
      <li>
        Per Ohlsson &amp; Stefan Seipel, “Real-time Rendering of Accumulated Snow”, SIGRAD
        2004.
      </li>
      <li>
        Morten S. Mikkelsen, “Bump Mapping Unparametrized Surfaces on the GPU”, 2010.
      </li>
      <li>
        Colin Barré-Brisebois &amp; Marc Bouchard, “Approximating Translucency for a Fast,
        Cheap and Convincing Subsurface Scattering Look”, GDC 2011.
      </li>
      <li>
        Wenzel Jakob et al., “Discrete Stochastic Microfacet Models”, SIGGRAPH 2014.
      </li>
      <li>Stephen G. Warren, “Optical Properties of Snow”, Reviews of Geophysics, 1982.</li>
      <li>
        Marco Pavanello &amp; Drew Perttula, Blender's “Real Snow” add-on (v1.3, bundled up to
        Blender 4.1): up-facing faces, scattered metaballs melted into one snow body.
      </li>
      <li>Geoff Wyvill et al., “Data Structure for Soft Objects”, The Visual Computer, 1986.</li>
      <li>
        Adam Winstral, Kelly Elder &amp; Robert E. Davis, “Spatial Snow Modeling of
        Wind-Redistributed Snow Using Terrain-Based Parameters”, Journal of Hydrometeorology,
        2002.
      </li>
      <li>
        John Lekner &amp; Michael C. Dorf, “Why Some Things Are Darker When Wet”, Applied
        Optics, 1988.
      </li>
      <li>Sarah Gibson, “Constrained Elastic Surface Nets”, MICCAI 1998.</li>
    </ul>

    <h3>Credits</h3>
    <ul>
      <li>Snowy hillside HDRI (<code>public/snow/snowy_hillside_1k.hdr</code>).</li>
    </ul>
  </SlideOut>
</template>
