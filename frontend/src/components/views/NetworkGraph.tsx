import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { Network } from 'vis-network/standalone';
import { DataSet } from 'vis-data/standalone';
import { useTracker } from '../../context/TrackerContext';
import { useTheme } from '../../context/ThemeContext';
import { 
  ZoomIn, 
  ZoomOut, 
  Maximize2, 
  Eye, 
  EyeOff, 
  ArrowRight, 
  ArrowDown, 
  RotateCcw,
  X
} from 'lucide-react';
import type { Node as VisBaseNode, Edge as VisBaseEdge } from 'vis-network/standalone';
import { MATERIAS_MAP } from '../../data/plan2023';
import { MATERIAS_GRAFO, buildDependenciesTree } from './graph/graphDependencies';
import { computeNodeVisualConfig, computeEdgeVisualConfig } from './graph/graphStyles';
import { GraphSearchBar } from './graph/GraphSearchBar';
import { GraphNodeInspector } from './graph/GraphNodeInspector';

interface VisNode extends VisBaseNode {
  id: number;
}

interface VisEdge extends VisBaseEdge {
  id: number;
  from: number;
  to: number;
  tipo: 'regular' | 'aprobada';
  dashes?: boolean | number[];
  title?: string;
  hidden?: boolean;
}

import {
  STORAGE_POSITIONS_KEY,
  STORAGE_FREE_MODE_KEY,
  STORAGE_DIRECTION_KEY,
  getCanonicalGraphPositions,
  isValidPositions,
  loadSavedPositions
} from './graph/graphPositions';

export const NetworkGraph: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const networkRef = useRef<Network | null>(null);
  const nodesDatasetRef = useRef<DataSet<VisNode> | null>(null);
  const edgesDatasetRef = useRef<DataSet<VisEdge> | null>(null);

  const [isFreeMode, setIsFreeMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem(STORAGE_FREE_MODE_KEY) === 'true';
  });
  const isFreeModeRef = useRef<boolean>(isFreeMode);
  useEffect(() => {
    isFreeModeRef.current = isFreeMode;
  }, [isFreeMode]);

  const [graphDirection, setGraphDirection] = useState<'UD' | 'LR'>(() => {
    if (typeof window === 'undefined') return 'UD';
    return localStorage.getItem(STORAGE_DIRECTION_KEY) === 'LR' ? 'LR' : 'UD';
  });
  const graphDirectionRef = useRef<'UD' | 'LR'>(graphDirection);
  useEffect(() => {
    graphDirectionRef.current = graphDirection;
  }, [graphDirection]);

  const toggleMateriaEstadoRef = useRef<(id: number) => void>(() => {});
  const setSelectedSubjectIdRef = useRef<(id: number | null) => void>(() => {});
  const setFocusedSubjectIdRef = useRef<(id: number | null) => void>(() => {});
  const focusedSubjectIdRef = useRef<number | null>(null);
  const fitToSafeAreaRef = useRef<(animate?: boolean) => void>(() => {});
  const prevNodeSignaturesRef = useRef<Map<number, string>>(new Map());
  const prevEdgeSignaturesRef = useRef<Map<number, string>>(new Map());

  const {
    estados,
    edgeMode,
    toggleMateriaEstado,
    setEstadoDirecto,
    esMateriaCursable,
    esMateriaRendible,
    setSelectedSubjectId,
    focusedSubjectId,
    setFocusedSubjectId,
    dimApproved,
    setDimApproved,
    criticalChainActive
  } = useTracker();

  const { themeConfig, colorMode } = useTheme();

  useEffect(() => {
    toggleMateriaEstadoRef.current = toggleMateriaEstado;
  }, [toggleMateriaEstado]);

  useEffect(() => {
    setSelectedSubjectIdRef.current = setSelectedSubjectId;
  }, [setSelectedSubjectId]);

  useEffect(() => {
    setFocusedSubjectIdRef.current = setFocusedSubjectId;
  }, [setFocusedSubjectId]);

  useEffect(() => {
    focusedSubjectIdRef.current = focusedSubjectId;
  }, [focusedSubjectId]);

  // Cálculo de dependencias delegado
  const dependenciesTree = useMemo(() => {
    return buildDependenciesTree(focusedSubjectId);
  }, [focusedSubjectId]);

  // Cálculo dinámico del largo de cada botón según el texto de las materias (IBM Plex Mono 13px)
  // Ancho aprox = caracteres * 8.2px + 28px padding + 4px borde
  const maxNodeWidth = useMemo(() => {
    const maxChars = Math.max(...MATERIAS_GRAFO.map(m => m.nombre.length));
    return Math.ceil(maxChars * 8.2 + 32); // ~172px para "Gestión Gerencial"
  }, []);

  const nodeHeight = 38;

  // Separación calculada para garantizar holgura visual óptima (espacio libre real entre tarjetas)
  const HORIZONTAL_GAP = 55; // Píxeles de espacio libre garantizados entre materias del mismo año en horizontal
  const VERTICAL_GAP = 34;   // Píxeles de espacio libre vertical garantizados

  const spacingConfig = useMemo(() => {
    return {
      UD: {
        // En modo vertical: materias del mismo año van en fila horizontal
        // nodeSpacing = ancho de tarjeta + margen horizontal libre
        nodeSpacing: maxNodeWidth + HORIZONTAL_GAP, // ~227px
        levelSeparation: 155, // separación vertical entre años (conservada a gusto del usuario)
        treeSpacing: maxNodeWidth + HORIZONTAL_GAP + 15 // ~242px
      },
      LR: {
        // En modo horizontal: materias del mismo año van en columna vertical
        // nodeSpacing = alto de tarjeta + margen vertical libre
        nodeSpacing: nodeHeight + VERTICAL_GAP, // ~72px
        levelSeparation: maxNodeWidth + 95, // ~267px (separación horizontal entre columnas de años)
        treeSpacing: 180
      }
    };
  }, [maxNodeWidth]);

  const getNodeVisualConfig = useCallback((m: (typeof MATERIAS_GRAFO)[0]) => {
    const cursable = esMateriaCursable(m);
    const rendible = esMateriaRendible(m);
    return computeNodeVisualConfig(
      m,
      estados,
      cursable,
      rendible,
      dependenciesTree,
      focusedSubjectId,
      themeConfig,
      colorMode,
      criticalChainActive,
      dimApproved
    );
  }, [estados, esMateriaCursable, esMateriaRendible, dependenciesTree, focusedSubjectId, themeConfig, colorMode, criticalChainActive, dimApproved]);

  const getEdgeVisualConfig = useCallback((fromId: number, toId: number, tipo: 'regular' | 'aprobada') => {
    return computeEdgeVisualConfig(
      fromId,
      toId,
      tipo,
      estados,
      edgeMode,
      dependenciesTree,
      focusedSubjectId,
      themeConfig,
      colorMode,
      criticalChainActive,
      dimApproved
    );
  }, [estados, edgeMode, dependenciesTree, focusedSubjectId, themeConfig, colorMode, criticalChainActive, dimApproved]);

  const getEdgeVisualConfigRef = useRef(getEdgeVisualConfig);
  useEffect(() => {
    getEdgeVisualConfigRef.current = getEdgeVisualConfig;
  }, [getEdgeVisualConfig]);

  const applyCleanHierarchicalLayout = useCallback((direction: 'UD' | 'LR', dragNodes: boolean) => {
    const net = networkRef.current;
    const nodesDataset = nodesDatasetRef.current;
    const edgesDataset = edgesDatasetRef.current;
    if (!net || !nodesDataset || !edgesDataset) return;

    const spacing = direction === 'LR' ? spacingConfig.LR : spacingConfig.UD;

    // 1. Mostrar temporalmente todas las aristas para que el algoritmo jerárquico considere el grafo completo
    const unhideEdges: Partial<VisEdge>[] = [];
    edgesDataset.forEach((edge: VisEdge) => {
      if (edge.hidden) {
        unhideEdges.push({ id: edge.id, hidden: false });
      }
    });
    if (unhideEdges.length > 0) {
      edgesDataset.update(unhideEdges);
    }

    // 2. Limpiar coordenadas previas usando null (vis-network ignora undefined)
    const clearNodes = MATERIAS_GRAFO.map(m => ({
      id: m.id,
      x: null,
      y: null,
      physics: false
    }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    nodesDataset.update(clearNodes as any);

    // 3. Recalcular layout jerárquico con la topología íntegra
    net.setOptions({
      layout: {
        hierarchical: {
          enabled: true,
          direction,
          levelSeparation: spacing.levelSeparation,
          nodeSpacing: spacing.nodeSpacing,
          treeSpacing: spacing.treeSpacing,
          blockShifting: true,
          edgeMinimization: false,
          parentCentralization: true,
          sortMethod: 'directed'
        }
      },
      physics: { enabled: false, stabilization: false },
      nodes: { physics: false },
      edges: { physics: false },
      interaction: {
        dragNodes: false,
        dragView: true
      }
    });

    net.redraw();
    const calculated = net.getPositions();
    const canonical = getCanonicalGraphPositions(direction);
    const finalPositions = isValidPositions(calculated, direction) ? calculated : canonical;

    // 4. Fijar las posiciones limpias y desactivar re-layout automático para evitar saltos al filtrar aristas
    const fixedNodes = MATERIAS_GRAFO.map(m => {
      const p = finalPositions[m.id] || canonical[m.id];
      return {
        id: m.id,
        x: p.x,
        y: p.y,
        physics: false
      };
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    nodesDataset.update(fixedNodes as any);

    net.setOptions({
      layout: { hierarchical: { enabled: false } },
      physics: { enabled: false, stabilization: false },
      nodes: { physics: false },
      edges: { physics: false },
      interaction: {
        dragNodes,
        dragView: true
      }
    });

    // 5. Restaurar visibilidad y estilo de aristas según el filtro activo
    const edgeUpdates: Partial<VisEdge>[] = [];
    const nextEdgeSignatures = new Map<number, string>();
    edgesDataset.forEach((edge: VisEdge) => {
      const cfg = getEdgeVisualConfigRef.current(edge.from, edge.to, edge.tipo);
      nextEdgeSignatures.set(edge.id, cfg.sig);
      edgeUpdates.push({
        id: edge.id,
        hidden: cfg.hidden,
        color: { color: cfg.color, opacity: 0.8 },
        width: cfg.width
      });
    });
    if (edgeUpdates.length > 0) {
      edgesDataset.update(edgeUpdates);
      prevEdgeSignaturesRef.current = nextEdgeSignatures;
    }

    requestAnimationFrame(() => {
      fitToSafeAreaRef.current(true);
    });
  }, [spacingConfig]);

  // Inicializar vis-network
  useEffect(() => {
    if (!containerRef.current) return;

    const initialNodes: VisNode[] = MATERIAS_GRAFO.map(m => {
      const cfg = getNodeVisualConfig(m);
      prevNodeSignaturesRef.current.set(m.id, cfg.sig);
      return {
        id: m.id,
        label: m.nombre,
        title: `${m.nombreCompleto} (${m.nivel}º Nivel · ${m.horas} hs)`,
        level: m.nivel,
        shape: 'box',
        borderRadius: 8,
        margin: { top: 10, bottom: 10, left: 14, right: 14 },
        color: { background: cfg.bg, border: cfg.border },
        font: { color: cfg.fontColor, size: 13, face: 'IBM Plex Mono' },
        borderWidth: cfg.bw,
        shadow: { enabled: cfg.shadowSize > 0, color: cfg.shadowColor, size: cfg.shadowSize, x: 0, y: 3 },
        physics: false
      };
    });

    let edgeId = 1;
    const rawEdges: VisEdge[] = [];
    MATERIAS_GRAFO.forEach(m => {
      m.reqRegular.forEach(c => {
        const id = edgeId++;
        const cfg = getEdgeVisualConfig(c, m.id, 'regular');
        const fromM = MATERIAS_MAP[c];
        prevEdgeSignaturesRef.current.set(id, cfg.sig);
        rawEdges.push({
          id,
          from: c,
          to: m.id,
          tipo: 'regular',
          dashes: [6, 4],
          hidden: false,
          title: `${fromM?.nombreCompleto || fromM?.nombre || c} ➔ ${m.nombreCompleto || m.nombre} (Req. Regular)`,
          color: { color: cfg.color, opacity: 0.8 },
          width: cfg.width,
          arrows: { to: { enabled: true, scaleFactor: 0.45, type: 'arrow' } },
          smooth: { enabled: true, type: 'cubicBezier', roundness: 0.5 },
          physics: false
        });
      });

      if (m.reqAprobada !== 'TODAS') {
        m.reqAprobada.forEach(c => {
          const id = edgeId++;
          const cfg = getEdgeVisualConfig(c, m.id, 'aprobada');
          const fromM = MATERIAS_MAP[c];
          prevEdgeSignaturesRef.current.set(id, cfg.sig);
          rawEdges.push({
            id,
            from: c,
            to: m.id,
            tipo: 'aprobada',
            dashes: false,
            hidden: false,
            title: `${fromM?.nombreCompleto || fromM?.nombre || c} ➔ ${m.nombreCompleto || m.nombre} (Req. Aprobada)`,
            color: { color: cfg.color, opacity: 0.8 },
            width: cfg.width,
            arrows: { to: { enabled: true, scaleFactor: 0.55, type: 'arrow' } },
            smooth: { enabled: true, type: 'cubicBezier', roundness: 0.5 },
            physics: false
          });
        });
      }
    });

    const nodesDataSet = new DataSet<VisNode>(initialNodes);
    const edgesDataSet = new DataSet<VisEdge>(rawEdges);

    nodesDatasetRef.current = nodesDataSet;
    edgesDatasetRef.current = edgesDataSet;

    const spacing = graphDirection === 'LR' ? spacingConfig.LR : spacingConfig.UD;

    const options = {
      layout: {
        hierarchical: {
          enabled: true,
          direction: graphDirection,
          levelSeparation: spacing.levelSeparation,
          nodeSpacing: spacing.nodeSpacing,
          treeSpacing: spacing.treeSpacing,
          blockShifting: true,
          edgeMinimization: false,
          parentCentralization: true,
          sortMethod: 'directed'
        }
      },
      physics: {
        enabled: false,
        stabilization: false
      },
      interaction: {
        selectConnectedEdges: false,
        hover: true,
        tooltipDelay: 200,
        zoomView: true,
        dragView: true,
        dragNodes: isFreeMode
      },
      nodes: {
        chosen: false,
        physics: false
      },
      edges: {
        chosen: false,
        physics: false
      }
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const net = new Network(containerRef.current, { nodes: nodesDataSet, edges: edgesDataSet }, options as any);
    networkRef.current = net;

    let isDraggingNode = false;

    // Detectar arrastre para evitar que soltar un nodo dispare el evento click
    net.on('dragStart', params => {
      if (params.nodes && params.nodes.length > 0) {
        isDraggingNode = true;
      }
    });

    net.on('dragEnd', params => {
      if (isDraggingNode) {
        setTimeout(() => {
          isDraggingNode = false;
        }, 80);
      }

      if (isFreeModeRef.current && params.nodes && params.nodes.length > 0) {
        // En Modo Libre: guardar posiciones personalizadas en cualquier coordenada 2D
        const positions = net.getPositions();
        if (isValidPositions(positions, graphDirectionRef.current)) {
          try {
            localStorage.setItem(STORAGE_POSITIONS_KEY, JSON.stringify(positions));
          } catch {
            // Ignorar
          }
        }
      }
    });

    // Click simple en una materia: alternar estado directamente (Pendiente -> Regular -> Aprobada -> Pendiente)
    net.on('click', params => {
      if (isDraggingNode) return;

      if (params.nodes && params.nodes.length > 0) {
        const clickedId = Number(params.nodes[0]);
        toggleMateriaEstadoRef.current(clickedId);
      } else {
        // Clic en el fondo vacío: limpia el foco / cadena crítica de búsqueda
        setFocusedSubjectIdRef.current(null);
      }
    });

    // Clic derecho en una materia: abrir la ficha modal completa (SubjectModal)
    net.on('oncontext', params => {
      params.event.preventDefault();
      const nodeId = net.getNodeAt(params.pointer.DOM);
      if (nodeId !== undefined) {
        setSelectedSubjectIdRef.current(Number(nodeId));
      }
    });

    net.once('afterDrawing', () => {
      net.redraw();

      // Fijar posiciones limpias tras el primer cálculo jerárquico para que filtrar aristas nunca desarme el grafo
      const currentPos = net.getPositions();
      const canonical = getCanonicalGraphPositions(graphDirectionRef.current);
      const basePos = isValidPositions(currentPos, graphDirectionRef.current) ? currentPos : canonical;
      const saved = isFreeModeRef.current ? loadSavedPositions(graphDirectionRef.current) : null;
      const posToUse = (saved && isValidPositions(saved, graphDirectionRef.current))
        ? saved
        : basePos;

      if (nodesDatasetRef.current) {
        const updates = MATERIAS_GRAFO.map(m => {
          const p = posToUse[m.id] || canonical[m.id];
          return {
            id: m.id,
            x: p.x,
            y: p.y,
            physics: false
          };
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        nodesDatasetRef.current.update(updates as any);
      }

      net.setOptions({
        layout: { hierarchical: { enabled: false } },
        physics: { enabled: false, stabilization: false },
        nodes: { physics: false },
        edges: { physics: false },
        interaction: {
          dragNodes: isFreeModeRef.current,
          dragView: true
        }
      });

      if (edgesDatasetRef.current) {
        const initialHiddenUpdates: Partial<VisEdge>[] = [];
        edgesDatasetRef.current.forEach((edge: VisEdge) => {
          const cfg = getEdgeVisualConfigRef.current(edge.from, edge.to, edge.tipo);
          if (cfg.hidden) {
            initialHiddenUpdates.push({ id: edge.id, hidden: true });
          }
        });
        if (initialHiddenUpdates.length > 0) {
          edgesDatasetRef.current.update(initialHiddenUpdates);
        }
      }

      fitToSafeAreaRef.current(false);
    });

    const initialRedrawTimer = setTimeout(() => {
      net.redraw();
      fitToSafeAreaRef.current(false);
    }, 100);

    const handleResize = () => {
      net.redraw();
      if (!focusedSubjectIdRef.current) {
        fitToSafeAreaRef.current(false);
      }
    };
    window.addEventListener('resize', handleResize);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        net.redraw();
        if (!focusedSubjectIdRef.current) {
          fitToSafeAreaRef.current(false);
        }
      });
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      clearTimeout(initialRedrawTimer);
      window.removeEventListener('resize', handleResize);
      if (resizeObserver) resizeObserver.disconnect();
      net.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Actualizar nodos y aristas cuando cambian estados o temas
  useEffect(() => {
    if (!nodesDatasetRef.current || !edgesDatasetRef.current) return;

    const nodeUpdates: Partial<VisNode>[] = [];
    const nextNodeSignatures = new Map<number, string>();

    MATERIAS_GRAFO.forEach(m => {
      const cfg = getNodeVisualConfig(m);
      nextNodeSignatures.set(m.id, cfg.sig);

      if (prevNodeSignaturesRef.current.get(m.id) !== cfg.sig) {
        nodeUpdates.push({
          id: m.id,
          color: { background: cfg.bg, border: cfg.border },
          font: { color: cfg.fontColor },
          borderWidth: cfg.bw,
          shadow: { enabled: cfg.shadowSize > 0, color: cfg.shadowColor, size: cfg.shadowSize, x: 0, y: 3 }
        });
      }
    });

    if (nodeUpdates.length > 0) {
      nodesDatasetRef.current.update(nodeUpdates);
      prevNodeSignaturesRef.current = nextNodeSignatures;
    }

    const edgeUpdates: Partial<VisEdge>[] = [];
    const nextEdgeSignatures = new Map<number, string>();

    edgesDatasetRef.current.forEach((edge: VisEdge) => {
      const cfg = getEdgeVisualConfig(edge.from, edge.to, edge.tipo);
      nextEdgeSignatures.set(edge.id, cfg.sig);

      if (prevEdgeSignaturesRef.current.get(edge.id) !== cfg.sig) {
        edgeUpdates.push({
          id: edge.id,
          hidden: cfg.hidden,
          color: { color: cfg.color, opacity: 0.8 },
          width: cfg.width
        });
      }
    });

    if (edgeUpdates.length > 0) {
      edgesDatasetRef.current.update(edgeUpdates);
      prevEdgeSignaturesRef.current = nextEdgeSignatures;
    }
  }, [getNodeVisualConfig, getEdgeVisualConfig]);

  // Cálculo exacto del bounding box de las materias en coordenadas de lienzo
  const getGraphBounds = useCallback(() => {
    const net = networkRef.current;
    if (!net) return null;
    const positions = net.getPositions();
    const ids = Object.keys(positions);
    if (ids.length === 0) return null;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const id of ids) {
      const pos = positions[id];
      if (typeof pos?.x === 'number' && typeof pos?.y === 'number') {
        if (pos.x < minX) minX = pos.x;
        if (pos.x > maxX) maxX = pos.x;
        if (pos.y < minY) minY = pos.y;
        if (pos.y > maxY) maxY = pos.y;
      }
    }

    if (!isFinite(minX) || !isFinite(maxX) || !isFinite(minY) || !isFinite(maxY)) return null;

    // Resguardo de medio nodo para margen, bordes y tipografía
    const padX = 105;
    const padY = 28;

    return {
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      width: Math.max((maxX - minX) + padX * 2, 200),
      height: Math.max((maxY - minY) + padY * 2, 200)
    };
  }, []);

  // Ajuste inteligente a área segura (Safe Area) para 720p, 1080p, 2K, 4K y Mobile
  const fitToSafeArea = useCallback((animate = true) => {
    const net = networkRef.current;
    const container = containerRef.current;
    if (!net || !container) return;

    const canvasW = container.clientWidth;
    const canvasH = container.clientHeight;
    if (canvasW === 0 || canvasH === 0) return;

    const bounds = getGraphBounds();
    if (!bounds) {
      net.fit({ maxZoomLevel: 3.5, animation: animate ? { duration: 380, easingFunction: 'easeInOutQuad' } : false });
      return;
    }

    // Insets de seguridad calibrados para dejar espacio a las barras flotantes
    const is4k = canvasW >= 3200;
    const is2k = canvasW >= 2200 && !is4k;
    const is1080p = canvasW >= 1600 && !is2k && !is4k;
    const isMobile = canvasW < 640;

    const topClearance = is4k ? 95 : is2k ? 75 : is1080p ? 60 : isMobile ? 55 : 48;
    const bottomClearance = is4k ? 95 : is2k ? 75 : is1080p ? 60 : isMobile ? 65 : 48;
    const sideClearance = is4k ? 120 : is2k ? 80 : is1080p ? 50 : isMobile ? 20 : 30;

    const usableW = Math.max(canvasW - sideClearance * 2, 100);
    const usableH = Math.max(canvasH - topClearance - bottomClearance, 100);

    // Escala proporcional óptima que llena la pantalla con 3% de colchón de seguridad
    const targetScale = Math.min(usableW / bounds.width, usableH / bounds.height) * 0.97;

    const verticalShiftInPixels = (topClearance - bottomClearance) / 2;
    const canvasOffsetY = verticalShiftInPixels / (targetScale || 1);

    net.moveTo({
      position: { x: bounds.centerX, y: bounds.centerY - canvasOffsetY },
      scale: targetScale,
      animation: animate ? { duration: 380, easingFunction: 'easeInOutQuad' } : false
    });
  }, [getGraphBounds]);

  useEffect(() => {
    fitToSafeAreaRef.current = fitToSafeArea;
  }, [fitToSafeArea]);

  // Controles de cámara
  const handleZoomIn = () => {
    if (!networkRef.current) return;
    const currentScale = networkRef.current.getScale();
    networkRef.current.moveTo({ scale: currentScale * 1.25, animation: { duration: 250, easingFunction: 'easeInOutQuad' } });
  };

  const handleZoomOut = () => {
    if (!networkRef.current) return;
    const currentScale = networkRef.current.getScale();
    networkRef.current.moveTo({ scale: currentScale * 0.8, animation: { duration: 250, easingFunction: 'easeInOutQuad' } });
  };

  const handleFit = () => {
    fitToSafeArea(true);
  };

  // Alternar dirección de visualización (Horizontal 'LR' vs Vertical 'UD')
  const handleToggleDirection = () => {
    const nextDir = graphDirection === 'UD' ? 'LR' : 'UD';
    setGraphDirection(nextDir);
    graphDirectionRef.current = nextDir;
    try {
      localStorage.setItem(STORAGE_DIRECTION_KEY, nextDir);
    } catch {
      // Ignorar
    }
    if (!networkRef.current) return;

    if (!isFreeMode) {
      applyCleanHierarchicalLayout(nextDir, false);
    }
  };

  // Alternar entre Modo Jerárquico y Modo Libre (arrastre manual con guardado)
  const handleToggleFreeMode = () => {
    const nextMode = !isFreeMode;
    setIsFreeMode(nextMode);
    isFreeModeRef.current = nextMode;
    try {
      localStorage.setItem(STORAGE_FREE_MODE_KEY, String(nextMode));
    } catch {
      // Ignorar
    }

    if (!networkRef.current || !nodesDatasetRef.current) return;

    if (nextMode) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (networkRef.current as any)?.physics?.stopSimulation?.();

      // 1. Obtener posiciones actuales si son válidas, o el layout canónico limpio
      const currentPos = networkRef.current.getPositions();
      const saved = loadSavedPositions(graphDirection);
      const canonical = getCanonicalGraphPositions(graphDirection);
      const posToUse = (saved && isValidPositions(saved, graphDirection))
        ? saved
        : (isValidPositions(currentPos, graphDirection) ? currentPos : canonical);

      // 2. Fijar { x, y } y physics: false para cada materia de forma que no salten ni se amontonen
      const nodeUpdates = MATERIAS_GRAFO.map(m => {
        const p = posToUse[m.id] || canonical[m.id];
        return {
          id: m.id,
          x: p.x,
          y: p.y,
          physics: false
        };
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      nodesDatasetRef.current.update(nodeUpdates as any);

      // 3. Habilitar arrastre libre individual de materias
      networkRef.current.setOptions({
        layout: { hierarchical: { enabled: false } },
        physics: { enabled: false, stabilization: false },
        nodes: { physics: false },
        edges: { physics: false },
        interaction: {
          dragNodes: true,
          dragView: true
        }
      });

      try {
        localStorage.setItem(STORAGE_POSITIONS_KEY, JSON.stringify(posToUse));
      } catch {
        // Ignorar
      }
      fitToSafeArea(true);
    } else {
      // Volver a Modo Jerárquico limpio
      applyCleanHierarchicalLayout(graphDirection, false);
    }
  };

  // Reiniciar disposición y zoom a posiciones jerárquicas limpias
  const handleResetLayout = () => {
    try {
      localStorage.removeItem('tracker_graph_positions');
      localStorage.removeItem(STORAGE_POSITIONS_KEY);
      localStorage.setItem(STORAGE_FREE_MODE_KEY, 'false');
    } catch {
      // Ignorar
    }
    setIsFreeMode(false);
    isFreeModeRef.current = false;

    applyCleanHierarchicalLayout(graphDirectionRef.current, false);
  };

  // Foco animado al buscar una materia
  const handleSearchFocus = (materiaId: number) => {
    setFocusedSubjectId(materiaId);
    if (networkRef.current) {
      networkRef.current.focus(materiaId, {
        scale: 1.2,
        animation: { duration: 550, easingFunction: 'easeInOutQuad' }
      });
    }
  };

  const handleCanvasKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const net = networkRef.current;
    if (!net) return;

    const step = 80;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const pos = typeof net.getViewPosition === 'function' ? net.getViewPosition() : { x: 0, y: 0 };
      const scale = typeof net.getScale === 'function' ? net.getScale() : 1;
      const delta = step / (scale || 1);
      const dx = e.key === 'ArrowLeft' ? -delta : e.key === 'ArrowRight' ? delta : 0;
      const dy = e.key === 'ArrowUp' ? -delta : e.key === 'ArrowDown' ? delta : 0;
      net.moveTo({
        position: { x: pos.x + dx, y: pos.y + dy },
        animation: { duration: 150, easingFunction: 'easeOutQuad' }
      });
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      handleZoomIn();
    } else if (e.key === '-') {
      e.preventDefault();
      handleZoomOut();
    } else if (e.key === '0') {
      e.preventDefault();
      handleFit();
    } else if (e.key === 'Escape' && focusedSubjectId) {
      e.preventDefault();
      setFocusedSubjectId(null);
    }
  };

  return (
    <div className="relative w-full h-full bg-(--bg-base) overflow-hidden select-none">
      <div 
        ref={containerRef} 
        className="w-full h-full cursor-grab active:cursor-grabbing outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--color-primary)"
        tabIndex={0}
        onKeyDown={handleCanvasKeyDown}
        aria-label="Grafo interactivo de correlatividades. Usa las flechas para desplazarte, + o - para acercar o alejar, 0 para centrar y Escape para quitar el foco."
      />

      {/* Barra de Búsqueda Flotante */}
      <div className="absolute top-3 left-3 md:top-3.5 md:left-4 2xl:top-5 2xl:left-6 z-20">
        <GraphSearchBar
          onSelectSubject={handleSearchFocus}
          estados={estados}
        />
      </div>

      {/* Banner flotante de Materia Enfocada */}
      {focusedSubjectId && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 md:top-3.5 2xl:top-5 z-20 flex flex-wrap items-center justify-center gap-2 sm:gap-3 2xl:gap-4 bg-(--bg-surface)/95 backdrop-blur-md border border-(--border-color) shadow-2xl py-1.5 sm:py-2 2xl:py-2.5 px-3 sm:px-4 2xl:px-6 rounded-xl 2xl:rounded-2xl font-mono text-xs 2xl:text-sm animate-in fade-in slide-in-from-top-3 max-w-[95vw]">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-(--color-primary)">
              {MATERIAS_GRAFO.find(m => m.id === focusedSubjectId)?.nombre}
            </span>
          </div>

          <div className="flex items-center gap-2 2xl:gap-3 border-l border-(--border-color) pl-2 sm:pl-3 2xl:pl-4 text-[11px] 2xl:text-xs">
            {/* Materias previas */}
            <div className="flex items-center gap-1">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Correlativas:</span>
              <span 
                className="px-2 py-0.5 2xl:px-2.5 2xl:py-1 rounded font-semibold border"
                style={{
                  backgroundColor: 'var(--color-regular-bg)',
                  borderColor: 'var(--color-regular-border)',
                  color: 'var(--color-regular)'
                }}
                title="Correlativas previas requeridas con regularidad"
              >
                {dependenciesTree?.ancestorsRegular.size || 0} regular
              </span>
              <span 
                className="px-2 py-0.5 2xl:px-2.5 2xl:py-1 rounded font-semibold border"
                style={{
                  backgroundColor: 'var(--color-aprobada-bg)',
                  borderColor: 'var(--color-aprobada-border)',
                  color: 'var(--color-aprobada)'
                }}
                title="Correlativas previas requeridas con examen final aprobado"
              >
                {dependenciesTree?.ancestorsAprobada.size || 0} aprobada
              </span>
            </div>

            <span className="text-slate-400 dark:text-slate-600 hidden sm:inline">|</span>

            {/* Materias posteriores */}
            <div className="flex items-center gap-1">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Posteriores:</span>
              <span 
                className="px-2 py-0.5 2xl:px-2.5 2xl:py-1 rounded font-semibold border"
                style={{
                  backgroundColor: 'var(--color-regular-bg)',
                  borderColor: 'var(--color-regular-border)',
                  color: 'var(--color-regular)'
                }}
                title="Materias posteriores que destraba con regularidad"
              >
                {dependenciesTree?.descendantsRegular.size || 0} regular
              </span>
              <span 
                className="px-2 py-0.5 2xl:px-2.5 2xl:py-1 rounded font-semibold border"
                style={{
                  backgroundColor: 'var(--color-aprobada-bg)',
                  borderColor: 'var(--color-aprobada-border)',
                  color: 'var(--color-aprobada)'
                }}
                title="Materias posteriores que destraba con examen final aprobado"
              >
                {dependenciesTree?.descendantsAprobada.size || 0} aprobada
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 ml-1 shrink-0">
            <button
              type="button"
              onClick={() => setSelectedSubjectId(focusedSubjectId)}
              className="px-2 2xl:px-3 py-0.5 2xl:py-1 rounded bg-(--bg-elevated) hover:bg-(--border-color) text-cyan-700 dark:text-cyan-300 text-[11px] 2xl:text-xs transition-colors border border-(--border-color) cursor-pointer"
            >
              Ficha
            </button>
            <button
              type="button"
              onClick={() => setFocusedSubjectId(null)}
              className="p-1 2xl:p-1.5 rounded text-slate-400 hover:text-(--text-body) hover:bg-(--bg-elevated) transition-colors cursor-pointer"
              title="Restablecer vista completa"
            >
              <X className="w-4 h-4 2xl:w-5 2xl:h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Controles flotantes superiores derechos: Orientación, Modo Libre & Atenuar Aprobadas */}
      <div className="absolute top-3 right-3 md:top-3.5 md:right-4 2xl:top-5 2xl:right-6 z-10 flex items-center gap-1.5 2xl:gap-2.5 bg-(--bg-surface)/90 backdrop-blur-md border border-(--border-color) p-1 2xl:p-1.5 rounded-xl 2xl:rounded-2xl shadow-lg font-mono text-xs 2xl:text-sm">
        {/* Toggle Orientación: Horizontal (LR) vs Vertical (UD) en modo jerárquico */}
        {!isFreeMode && (
          <button
            type="button"
            onClick={handleToggleDirection}
            className={`flex items-center gap-1 2xl:gap-1.5 px-2.5 2xl:px-3.5 py-1.5 2xl:py-2 rounded-lg 2xl:rounded-xl transition-colors min-h-8.5 2xl:min-h-10 cursor-pointer text-slate-700 dark:text-slate-300 font-semibold hover:text-(--text-body) ${
              graphDirection === 'LR' ? 'bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border border-cyan-500/40 font-bold' : ''
            }`}
            title={`Orientación actual: ${graphDirection === 'UD' ? 'Vertical (Arriba-Abajo)' : 'Horizontal (Izquierda-Derecha)'}. Clic para alternar.`}
          >
            {graphDirection === 'UD' ? <ArrowDown className="w-3.5 h-3.5 2xl:w-4 2xl:h-4" /> : <ArrowRight className="w-3.5 h-3.5 2xl:w-4 2xl:h-4" />}
            <span className="hidden sm:inline">{graphDirection === 'UD' ? 'Vertical' : 'Horizontal'}</span>
          </button>
        )}

        {/* Interruptor Switch de Modo Libre */}
        <button
          type="button"
          role="switch"
          aria-checked={isFreeMode}
          aria-label="Interruptor de Modo Libre"
          onClick={handleToggleFreeMode}
          className={`flex items-center gap-2 2xl:gap-2.5 px-2.5 2xl:px-3.5 py-1.5 2xl:py-2 rounded-lg 2xl:rounded-xl border transition-all cursor-pointer select-none ${
            isFreeMode
              ? 'bg-purple-500/15 border-purple-500/40'
              : 'border-transparent hover:bg-(--bg-elevated)'
          }`}
          title={isFreeMode ? 'Modo Libre activo: arrastrá las materias libremente a cualquier posición 2D (se guarda tu orden)' : 'Modo Jerárquico activo: las materias rebotan y mantienen su estructura ordenada por niveles. Clic para activar Modo Libre.'}
        >
          <span className="text-[11px] 2xl:text-xs font-semibold text-(--text-body) hidden sm:inline">
            Modo Libre
          </span>
          <span
            className={`relative inline-flex h-5 w-9 2xl:h-6 2xl:w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
              isFreeMode ? 'bg-purple-600 dark:bg-purple-500' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 2xl:h-5 2xl:w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                isFreeMode ? 'translate-x-4 2xl:translate-x-5' : 'translate-x-0'
              }`}
            />
          </span>
        </button>

        {/* Toggle Atenuar Aprobadas */}
        <button
          type="button"
          onClick={() => setDimApproved(prev => !prev)}
          className={`flex items-center gap-1.5 2xl:gap-2 px-2.5 2xl:px-3.5 py-1.5 2xl:py-2 rounded-lg 2xl:rounded-xl transition-colors min-h-8.5 2xl:min-h-10 cursor-pointer ${
            dimApproved
              ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 font-bold border border-emerald-500/40 shadow-sm'
              : 'text-slate-700 dark:text-slate-300 font-semibold hover:text-(--text-body)'
          }`}
          title="Atenuar materias ya aprobadas para concentrarse en las materias pendientes y regulares"
        >
          {dimApproved ? <EyeOff className="w-3.5 h-3.5 2xl:w-4 2xl:h-4 text-emerald-500" /> : <Eye className="w-3.5 h-3.5 2xl:w-4 2xl:h-4" />}
          <span className="hidden sm:inline">Atenuar Aprobadas</span>
        </button>
      </div>

      {/* Inspector de Nodo Flotante (Mini-HUD en esquina) */}
      <GraphNodeInspector
        focusedSubjectId={focusedSubjectId}
        estados={estados}
        onClose={() => setFocusedSubjectId(null)}
        onOpenDetails={(id) => setSelectedSubjectId(id)}
        onSetEstadoDirecto={(id, est) => setEstadoDirecto(id, est)}
      />

      {/* Controles flotantes de Zoom y Reset Layout */}
      <div className="absolute bottom-3 right-3 md:bottom-4 md:right-4 2xl:bottom-6 2xl:right-6 flex flex-col gap-1.5 2xl:gap-2 bg-(--bg-surface)/95 backdrop-blur-md p-1.5 2xl:p-2 rounded-2xl 2xl:rounded-3xl border border-(--border-color) shadow-2xl z-20">
        <button
          type="button"
          onClick={handleResetLayout}
          aria-label="Restablecer disposición del grafo"
          className="p-2 2xl:p-2.5 rounded-lg 2xl:rounded-xl text-(--text-body) hover:bg-(--bg-elevated) transition-colors min-w-9 min-h-9 2xl:min-w-11 2xl:min-h-11 flex items-center justify-center cursor-pointer"
          title="Restablecer Disposición / Layout"
        >
          <RotateCcw className="w-4 h-4 2xl:w-5 2xl:h-5 text-(--color-primary)" />
        </button>
        <button
          type="button"
          onClick={handleZoomIn}
          aria-label="Acercar vista del grafo"
          className="p-2 2xl:p-2.5 rounded-lg 2xl:rounded-xl text-(--text-body) hover:bg-(--bg-elevated) transition-colors min-w-9 min-h-9 2xl:min-w-11 2xl:min-h-11 flex items-center justify-center cursor-pointer"
          title="Acercar (Zoom In)"
        >
          <ZoomIn className="w-4 h-4 2xl:w-5 2xl:h-5" />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          aria-label="Alejar vista del grafo"
          className="p-2 2xl:p-2.5 rounded-lg 2xl:rounded-xl text-(--text-body) hover:bg-(--bg-elevated) transition-colors min-w-9 min-h-9 2xl:min-w-11 2xl:min-h-11 flex items-center justify-center cursor-pointer"
          title="Alejar (Zoom Out)"
        >
          <ZoomOut className="w-4 h-4 2xl:w-5 2xl:h-5" />
        </button>
        <button
          type="button"
          onClick={handleFit}
          aria-label="Ajustar y centrar grafo"
          className="p-2 2xl:p-2.5 rounded-lg 2xl:rounded-xl text-(--text-body) hover:bg-(--bg-elevated) transition-colors min-w-9 min-h-9 2xl:min-w-11 2xl:min-h-11 flex items-center justify-center cursor-pointer"
          title="Ajustar y Centrar"
        >
          <Maximize2 className="w-4 h-4 2xl:w-5 2xl:h-5" />
        </button>
      </div>

      {/* Guía rápida flotante (solo cuando no hay materia enfocada) */}
      {!focusedSubjectId && (
        <div className="absolute bottom-3 left-3 md:bottom-4 md:left-4 2xl:bottom-6 2xl:left-6 hidden md:flex items-center gap-3 2xl:gap-5 px-3 py-1.5 2xl:px-4 2xl:py-2 rounded-xl 2xl:rounded-2xl bg-(--bg-surface)/90 backdrop-blur-md border border-(--border-color) text-[10px] 2xl:text-xs font-mono text-slate-800 dark:text-slate-200 pointer-events-none shadow-xl font-medium">
          <span className="flex items-center gap-1 2xl:gap-1.5">
            <kbd className="px-1.5 py-0.5 rounded bg-(--bg-elevated) border border-(--border-color) text-(--text-body) font-bold">Click</kbd>
            <span>Cambiar estado</span>
          </span>
          <span className="flex items-center gap-1 2xl:gap-1.5">
            <kbd className="px-1.5 py-0.5 rounded bg-(--bg-elevated) border border-(--border-color) text-(--text-body) font-bold">Buscar</kbd>
            <span>Cadena crítica</span>
          </span>
          <span className="flex items-center gap-1 2xl:gap-1.5">
            <kbd className="px-1.5 py-0.5 rounded bg-(--bg-elevated) border border-(--border-color) text-(--text-body) font-bold">Click Der.</kbd>
            <span>Ficha</span>
          </span>
          <div className="flex items-center gap-2.5 2xl:gap-3.5 border-l border-(--border-color) pl-2.5 2xl:pl-3.5">
            <span className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--color-regular)' }}>
              <span className="inline-block w-3.5 border-t-2 border-dashed" style={{ borderColor: 'var(--color-regular)' }} />
              <span>Req. Regular</span>
            </span>
            <span className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--color-aprobada)' }}>
              <span className="inline-block w-3.5 border-t-2" style={{ borderColor: 'var(--color-aprobada)' }} />
              <span>Req. Aprobada</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
