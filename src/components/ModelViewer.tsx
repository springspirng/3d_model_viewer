import React, { useRef, useState, useEffect, Suspense } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Environment, ContactShadows, useProgress, Html } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader, FBXLoader, OBJLoader, RGBELoader } from 'three-stdlib';
import { Upload, Box, Play, Pause, Layers, Image as ImageIcon, Sun, RotateCw } from 'lucide-react';

type ViewportMode = '3D' | '3D+2D' | '2D';
type RenderMode = 'Final Render' | 'Wireframe' | 'Matcap' | 'Vertex Normals';
type MaterialChannel = 'All' | 'Base Color' | 'Metalness' | 'Roughness' | 'Normal Map';

interface CustomTextures {
  baseColor: THREE.Texture | null;
  normal: THREE.Texture | null;
  roughness: THREE.Texture | null;
  metalness: THREE.Texture | null;
}

function Loader() {
  const { progress } = useProgress();
  return <Html center><div className="text-white bg-black/80 px-4 py-2 rounded-lg font-mono text-sm border border-zinc-700">{progress.toFixed(1)}% loaded</div></Html>;
}

function Animator({ model, animations, isPlaying, progress, onProgressUpdate }: any) {
  const mixer = useRef<THREE.AnimationMixer | null>(null);
  const action = useRef<THREE.AnimationAction | null>(null);

  useEffect(() => {
    if (!model || !animations || animations.length === 0) return;
    mixer.current = new THREE.AnimationMixer(model);
    action.current = mixer.current.clipAction(animations[0]);
    action.current.play();

    return () => {
      mixer.current?.stopAllAction();
    };
  }, [model, animations]);

  useFrame((_, delta) => {
    if (!mixer.current || !action.current) return;

    const duration = action.current.getClip().duration;
    
    if (isPlaying) {
      mixer.current.update(delta);
      const currentTime = action.current.time;
      onProgressUpdate(currentTime / duration);
    } else {
      action.current.time = progress * duration;
      mixer.current.update(0);
    }
  });

  return null;
}

function Model({ url, fileType, renderMode, materialChannel, customTextures, onModelLoaded }: any) {
  const [model, setModel] = useState<THREE.Object3D | null>(null);

  useEffect(() => {
    if (!url || !fileType) return;

    const handleLoad = (loadedData: any) => {
      const loadedModel = loadedData.scene || loadedData;
      const anims = loadedData.animations || [];

      // Center and scale
      const box = new THREE.Box3().setFromObject(loadedModel);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z);
      const scale = 5 / maxDim;
      loadedModel.scale.setScalar(scale);
      loadedModel.position.sub(center.multiplyScalar(scale));

      const extractedTextures: Record<string, string | null> = {
        baseColor: null, normal: null, roughness: null, metalness: null
      };

      const getTextureUrl = (texture: THREE.Texture): string | null => {
        if (!texture || !texture.image) return null;
        const image = texture.image as any;
        if (image.src && typeof image.src === 'string') return image.src;
        if (image instanceof ImageBitmap || image instanceof HTMLCanvasElement || image instanceof HTMLImageElement) {
          try {
            const canvas = document.createElement('canvas');
            canvas.width = image.width;
            canvas.height = image.height;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(image, 0, 0);
              return canvas.toDataURL();
            }
          } catch (e) {
            console.warn("Could not extract texture URL", e);
          }
        }
        return null;
      };

      // Save original materials
      loadedModel.traverse((child: any) => {
        if (child.isMesh) {
          if (Array.isArray(child.material)) {
            child.userData.originalMaterial = child.material.map((m: any) => m.clone());
          } else {
            child.userData.originalMaterial = child.material.clone();
            const mat = child.material;
            if (mat.map && !extractedTextures.baseColor) extractedTextures.baseColor = getTextureUrl(mat.map);
            if (mat.normalMap && !extractedTextures.normal) extractedTextures.normal = getTextureUrl(mat.normalMap);
            if (mat.roughnessMap && !extractedTextures.roughness) extractedTextures.roughness = getTextureUrl(mat.roughnessMap);
            if (mat.metalnessMap && !extractedTextures.metalness) extractedTextures.metalness = getTextureUrl(mat.metalnessMap);
          }
        }
      });

      setModel(loadedModel);
      onModelLoaded(loadedModel, anims, extractedTextures);
    };

    if (fileType.match(/gltf|glb/)) {
      new GLTFLoader().load(url, handleLoad);
    } else if (fileType.match(/fbx/)) {
      new FBXLoader().load(url, handleLoad);
    } else if (fileType.match(/obj/)) {
      new OBJLoader().load(url, handleLoad);
    } else if (fileType.match(/usdz/)) {
      import('three/examples/jsm/loaders/USDZLoader.js')
        .then(({ USDZLoader }) => new USDZLoader().load(url, handleLoad))
        .catch(err => console.error("USDZLoader error:", err));
    }
  }, [url, fileType]);

  useEffect(() => {
    if (!model) return;
    
    model.traverse((child: any) => {
      if (child.isMesh && child.userData.originalMaterial) {
        let orig = child.userData.originalMaterial;
        let baseMat = Array.isArray(orig) ? orig[0] : orig;

        // Apply custom textures
        if (customTextures.baseColor) baseMat.map = customTextures.baseColor;
        if (customTextures.normal) baseMat.normalMap = customTextures.normal;
        if (customTextures.roughness) baseMat.roughnessMap = customTextures.roughness;
        if (customTextures.metalness) baseMat.metalnessMap = customTextures.metalness;
        baseMat.needsUpdate = true;

        // Apply Render Mode / Channel
        if (renderMode === 'Wireframe') {
          child.material = new THREE.MeshBasicMaterial({ wireframe: true, color: 0x00ff00 });
        } else if (renderMode === 'Vertex Normals') {
          child.material = new THREE.MeshNormalMaterial();
        } else if (renderMode === 'Matcap') {
          child.material = new THREE.MeshMatcapMaterial();
        } else {
          if (materialChannel === 'Base Color') {
            child.material = new THREE.MeshBasicMaterial({ map: baseMat.map, color: baseMat.color || 0xffffff });
          } else if (materialChannel === 'Normal Map') {
            child.material = new THREE.MeshBasicMaterial({ map: baseMat.normalMap });
          } else if (materialChannel === 'Roughness') {
            child.material = new THREE.MeshBasicMaterial({ map: baseMat.roughnessMap });
          } else if (materialChannel === 'Metalness') {
            child.material = new THREE.MeshBasicMaterial({ map: baseMat.metalnessMap });
          } else {
            child.material = Array.isArray(orig) ? orig : baseMat;
          }
        }
      }
    });
  }, [model, renderMode, materialChannel, customTextures]);

  return model ? <primitive object={model} /> : null;
}

export default function ModelViewer() {
  const [modelUrl, setModelUrl] = useState<string | null>(null);
  const [modelType, setModelType] = useState<string | null>(null);
  const [loadedModel, setLoadedModel] = useState<THREE.Object3D | null>(null);
  
  const [originalTextureUrls, setOriginalTextureUrls] = useState<Record<string, string | null>>({
    baseColor: null, normal: null, roughness: null, metalness: null
  });

  // Environment State
  const [envPreset, setEnvPreset] = useState<string>('studio');
  const [envMap, setEnvMap] = useState<THREE.Texture | null>(null);
  const [showEnvBackground, setShowEnvBackground] = useState(false);

  // Orientation State
  const [upAxis, setUpAxis] = useState<'Y' | 'Z'>('Y');
  const [flipY, setFlipY] = useState(false);
  const [flipZ, setFlipZ] = useState(false);

  // Inspector State
  const [viewportMode, setViewportMode] = useState<ViewportMode>('3D');
  const [renderMode, setRenderMode] = useState<RenderMode>('Final Render');
  const [materialChannel, setMaterialChannel] = useState<MaterialChannel>('All');
  
  // Animation State
  const [animations, setAnimations] = useState<THREE.AnimationClip[]>([]);
  const [isPlaying, setIsPlaying] = useState(true);
  const [progress, setProgress] = useState(0);

  // Textures State
  const [customTextures, setCustomTextures] = useState<CustomTextures>({
    baseColor: null,
    normal: null,
    roughness: null,
    metalness: null
  });
  const [customTextureUrls, setCustomTextureUrls] = useState<Record<string, string | null>>({
    baseColor: null,
    normal: null,
    roughness: null,
    metalness: null
  });

  const handleModelUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      setModelUrl(url);
      const ext = file.name.split('.').pop()?.toLowerCase();
      setModelType(ext || null);
      setAnimations([]);
      setProgress(0);
      setIsPlaying(true);
      setOriginalTextureUrls({ baseColor: null, normal: null, roughness: null, metalness: null });
      setCustomTextures({ baseColor: null, normal: null, roughness: null, metalness: null });
      setCustomTextureUrls({ baseColor: null, normal: null, roughness: null, metalness: null });
      setUpAxis('Y');
      setFlipY(false);
      setFlipZ(false);
    }
  };

  const handleEnvUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      new RGBELoader().load(url, (texture) => {
        texture.mapping = THREE.EquirectangularReflectionMapping;
        setEnvMap(texture);
      });
    }
  };

  const handleTextureUpload = (type: keyof CustomTextures, event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      const texture = new THREE.TextureLoader().load(url);
      if (type === 'baseColor') {
        texture.colorSpace = THREE.SRGBColorSpace;
      }
      texture.flipY = false;
      
      setCustomTextures(prev => ({ ...prev, [type]: texture }));
      setCustomTextureUrls(prev => ({ ...prev, [type]: url }));
    }
  };

  const render2DView = () => {
    const displayTextures = {
      baseColor: customTextureUrls.baseColor || originalTextureUrls.baseColor,
      normal: customTextureUrls.normal || originalTextureUrls.normal,
      roughness: customTextureUrls.roughness || originalTextureUrls.roughness,
      metalness: customTextureUrls.metalness || originalTextureUrls.metalness,
    };

    const channelMap: Record<string, keyof CustomTextures> = {
      'All': 'baseColor',
      'Base Color': 'baseColor',
      'Normal Map': 'normal',
      'Roughness': 'roughness',
      'Metalness': 'metalness'
    };

    const activeKey = channelMap[materialChannel];
    const activeUrl = displayTextures[activeKey];
    const isCustom = !!customTextureUrls[activeKey];
    const displayTitle = materialChannel === 'All' ? 'Base Color (Default)' : materialChannel;

    return (
      <div className="flex-1 min-w-0 bg-zinc-900 p-8 flex flex-col items-center justify-center border-l border-zinc-800 relative">
        {activeUrl ? (
          <div className="w-full h-full relative flex items-center justify-center bg-zinc-800/50 rounded-xl border border-zinc-700/50 p-4 shadow-inner">
            <img src={activeUrl} alt={activeKey} className="max-w-full max-h-full object-contain drop-shadow-2xl" />
            <div className="absolute top-4 left-4 bg-zinc-900/80 backdrop-blur-sm text-zinc-300 text-xs px-3 py-1.5 rounded-lg font-medium uppercase tracking-wider border border-zinc-700/50">
              {displayTitle}
            </div>
            {isCustom && (
              <div className="absolute top-4 right-4 bg-indigo-500 text-white text-[10px] px-2 py-1 rounded-md font-bold uppercase shadow-lg shadow-indigo-500/20">
                Custom
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-zinc-500">
            <ImageIcon className="w-16 h-16 mb-4 opacity-20" />
            <p>No texture found for {displayTitle}.</p>
            <p className="text-sm mt-2 opacity-60">Upload a custom texture in the inspector.</p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-screen bg-zinc-950 text-white font-sans overflow-hidden">
      
      {/* Left Sidebar: Model Inspector */}
      <div className="w-72 bg-zinc-950 border-r border-zinc-800 flex flex-col h-full overflow-y-auto shrink-0 z-20 shadow-xl">
        <div className="p-4 border-b border-zinc-800 font-medium flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-indigo-400" /> 
            <span>Model Inspector</span>
          </div>
          <label className="flex items-center justify-center w-8 h-8 bg-indigo-600 hover:bg-indigo-700 rounded cursor-pointer transition-colors" title="Upload Model">
            <Upload className="w-4 h-4" />
            <input type="file" className="hidden" accept=".glb,.gltf,.obj,.fbx,.usdz" onChange={handleModelUpload} />
          </label>
        </div>

        {/* Viewport */}
        <div className="p-5 border-b border-zinc-800/50">
          <div className="text-[10px] text-zinc-500 mb-3 uppercase tracking-widest font-bold">Viewport</div>
          <div className="flex bg-zinc-900 rounded-lg p-1 border border-zinc-800">
            {['3D', '3D+2D', '2D'].map(mode => (
              <button
                key={mode}
                onClick={() => setViewportMode(mode as ViewportMode)}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-all ${viewportMode === mode ? 'bg-zinc-700 text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-300'}`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        {/* Orientation */}
        <div className="p-5 border-b border-zinc-800/50">
          <div className="text-[10px] text-zinc-500 mb-3 uppercase tracking-widest font-bold flex items-center gap-1.5">
            <RotateCw className="w-3 h-3" /> Orientation
          </div>
          <div className="space-y-3">
            <div>
              <label className="text-xs text-zinc-400 mb-1.5 block">Up Axis</label>
              <div className="flex bg-zinc-900 rounded-lg p-1 border border-zinc-800">
                {['Y', 'Z'].map(axis => (
                  <button
                    key={axis}
                    onClick={() => setUpAxis(axis as 'Y' | 'Z')}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-all ${upAxis === axis ? 'bg-zinc-700 text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-300'}`}
                  >
                    {axis}-Up
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={flipY} 
                  onChange={(e) => setFlipY(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
                />
                <span className="text-xs text-zinc-400">Flip Y</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={flipZ} 
                  onChange={(e) => setFlipZ(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
                />
                <span className="text-xs text-zinc-400">Flip Z</span>
              </label>
            </div>
          </div>
        </div>

        {/* Render Modes */}
        <div className="p-5 border-b border-zinc-800/50">
          <div className="text-[10px] text-zinc-500 mb-3 uppercase tracking-widest font-bold">Render</div>
          <div className="space-y-1">
            {['Final Render', 'Wireframe', 'Matcap', 'Vertex Normals'].map(mode => (
              <button
                key={mode}
                onClick={() => { setRenderMode(mode as RenderMode); setMaterialChannel('All'); }}
                className={`w-full text-left px-3 py-2.5 rounded-lg transition-all flex items-center gap-3 text-sm ${renderMode === mode && materialChannel === 'All' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}`}
              >
                <div className={`w-3.5 h-3.5 rounded-full border-2 ${renderMode === mode && materialChannel === 'All' ? 'border-indigo-500 bg-indigo-500' : 'border-zinc-600 bg-transparent'}`} />
                {mode}
              </button>
            ))}
          </div>
        </div>

        {/* Environment */}
        <div className="p-5 border-b border-zinc-800/50">
          <div className="text-[10px] text-zinc-500 mb-3 uppercase tracking-widest font-bold flex items-center gap-1.5">
            <Sun className="w-3 h-3" /> Environment
          </div>
          <div className="space-y-3">
            <select 
              value={envPreset}
              onChange={(e) => { setEnvPreset(e.target.value); setEnvMap(null); }}
              className="w-full bg-zinc-900 border border-zinc-800 text-zinc-300 text-sm rounded-lg px-3 py-2 outline-none focus:border-indigo-500"
            >
              <option value="studio">Studio</option>
              <option value="city">City</option>
              <option value="sunset">Sunset</option>
              <option value="dawn">Dawn</option>
              <option value="night">Night</option>
              <option value="warehouse">Warehouse</option>
              <option value="forest">Forest</option>
              <option value="apartment">Apartment</option>
              <option value="park">Park</option>
              <option value="lobby">Lobby</option>
            </select>
            
            <label className="flex items-center justify-between px-3 py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700 rounded-lg cursor-pointer transition-all group">
              <span className="text-sm text-zinc-400 group-hover:text-zinc-200">Custom HDRI (.hdr)</span>
              <div className="flex items-center gap-2">
                {envMap && <div className="w-2 h-2 rounded-full bg-emerald-500" title="Loaded" />}
                <Upload className="w-4 h-4 text-zinc-600 group-hover:text-zinc-400" />
              </div>
              <input type="file" className="hidden" accept=".hdr" onChange={handleEnvUpload} />
            </label>

            <label className="flex items-center gap-2 px-1 cursor-pointer">
              <input 
                type="checkbox" 
                checked={showEnvBackground} 
                onChange={(e) => setShowEnvBackground(e.target.checked)}
                className="rounded border-zinc-700 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
              />
              <span className="text-xs text-zinc-400">Show Background</span>
            </label>
          </div>
        </div>

        {/* Material Channels */}
        <div className="p-5 border-b border-zinc-800/50">
          <div className="text-[10px] text-zinc-500 mb-3 uppercase tracking-widest font-bold">Material Channels</div>
          <div className="space-y-1">
            {['Base Color', 'Metalness', 'Roughness', 'Normal Map'].map(channel => (
              <button
                key={channel}
                onClick={() => { setMaterialChannel(channel as MaterialChannel); setRenderMode('Final Render'); }}
                className={`w-full text-left px-3 py-2.5 rounded-lg transition-all flex items-center gap-3 text-sm ${materialChannel === channel ? 'bg-indigo-500/10 text-indigo-400' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}`}
              >
                <div className={`w-3.5 h-3.5 rounded-full border-2 ${materialChannel === channel ? 'border-indigo-500 bg-indigo-500' : 'border-zinc-600 bg-transparent'}`} />
                {channel}
              </button>
            ))}
          </div>
        </div>

        {/* PBR Textures Upload */}
        <div className="p-5 pb-24">
          <div className="text-[10px] text-zinc-500 mb-3 uppercase tracking-widest font-bold">PBR Textures (Manual)</div>
          <div className="space-y-2">
            {(['baseColor', 'metalness', 'roughness', 'normal'] as const).map(type => (
              <label key={type} className="flex items-center justify-between px-3 py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700 rounded-lg cursor-pointer transition-all group">
                <span className="text-sm text-zinc-400 group-hover:text-zinc-200 capitalize">{type.replace(/([A-Z])/g, ' $1').trim()}</span>
                <div className="flex items-center gap-2">
                  {customTextureUrls[type] && <div className="w-2 h-2 rounded-full bg-emerald-500" title="Loaded" />}
                  <Upload className="w-4 h-4 text-zinc-600 group-hover:text-zinc-400" />
                </div>
                <input type="file" className="hidden" accept="image/*" onChange={(e) => handleTextureUpload(type, e)} />
              </label>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 relative flex flex-col bg-zinc-900">
        
        {/* Viewport Splitter */}
        <div className="flex-1 flex overflow-hidden">
          
          {/* 3D Canvas */}
          {(viewportMode === '3D' || viewportMode === '3D+2D') && (
            <div className="flex-1 min-w-0 relative">
              {!modelUrl && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
                  <div className="text-center text-zinc-500">
                    <Box className="w-20 h-20 mx-auto mb-6 opacity-20" />
                    <p className="text-xl font-medium text-zinc-400">Upload a 3D model to begin</p>
                    <p className="text-sm mt-2 opacity-60">Supports .glb, .gltf, .obj, .fbx, .usdz</p>
                  </div>
                </div>
              )}
              
              <Canvas camera={{ position: [5, 5, 5], fov: 50 }} gl={{ preserveDrawingBuffer: true }}>
                <color attach="background" args={['#18181b']} />
                
                <Suspense fallback={<Loader />}>
                  <ambientLight intensity={0.5} />
                  <directionalLight position={[10, 10, 5]} intensity={1} castShadow />
                  
                  {envMap ? (
                    <Environment map={envMap} background={showEnvBackground} />
                  ) : (
                    <Environment preset={envPreset as any} background={showEnvBackground} />
                  )}

                  <group 
                    rotation={[(upAxis === 'Z' ? -Math.PI / 2 : 0), 0, 0]} 
                    scale={[1, flipY ? -1 : 1, flipZ ? -1 : 1]}
                  >
                    <Model 
                      url={modelUrl} 
                      fileType={modelType} 
                      renderMode={renderMode}
                      materialChannel={materialChannel}
                      customTextures={customTextures}
                      onModelLoaded={(m: any, anims: any, textures: any) => {
                        setLoadedModel(m);
                        setAnimations(anims);
                        if (textures) setOriginalTextureUrls(textures);
                      }}
                    />
                  </group>

                  <ContactShadows position={[0, -2.5, 0]} opacity={0.4} scale={20} blur={2} far={4.5} />
                  <OrbitControls makeDefault autoRotate={!modelUrl} autoRotateSpeed={0.5} />
                  
                  <Animator 
                    model={loadedModel}
                    animations={animations}
                    isPlaying={isPlaying}
                    progress={progress}
                    onProgressUpdate={setProgress}
                  />
                </Suspense>
              </Canvas>
            </div>
          )}

          {/* 2D View */}
          {(viewportMode === '2D' || viewportMode === '3D+2D') && render2DView()}
        </div>

        {/* Animation Bottom Bar */}
        {animations.length > 0 && (
          <div className="h-16 bg-zinc-950 border-t border-zinc-800 flex items-center px-6 gap-6 z-20 shrink-0">
            <button
              onClick={() => setIsPlaying(!isPlaying)}
              className="w-10 h-10 flex items-center justify-center bg-indigo-600 hover:bg-indigo-500 rounded-full text-white transition-colors shadow-lg shadow-indigo-900/20"
            >
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-1" />}
            </button>
            <div className="flex-1 flex items-center gap-4">
              <span className="text-xs text-zinc-400 font-mono text-right whitespace-nowrap min-w-[140px]">
                {(progress * animations[0].duration).toFixed(2)}s / {animations[0].duration.toFixed(2)}s
                <span className="opacity-50 ml-2">
                  {Math.floor(progress * animations[0].duration * 30)}f
                </span>
              </span>
              <div className="relative flex-1 h-2 bg-zinc-800 rounded-full overflow-hidden group cursor-pointer">
                <div 
                  className="absolute top-0 left-0 h-full bg-indigo-500 transition-all duration-75"
                  style={{ width: `${progress * 100}%` }}
                />
                <input
                  type="range"
                  min="0" max="1" step="0.001"
                  value={progress}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setProgress(parseFloat(e.target.value));
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
