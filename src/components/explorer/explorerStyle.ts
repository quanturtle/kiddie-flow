import {
  Database,
  FileCode2,
  GitFork,
  Layers,
  Network,
  StickyNote,
  Target,
  LucideIcon,
} from 'lucide-react';
import { GraphNodeKind } from '../../graph/types';

export type ZoomLod = 'low' | 'mid' | 'high';

export const getZoomLod = (zoom: number): ZoomLod => {
  if (zoom < 0.42) return 'low';
  if (zoom < 0.85) return 'mid';
  return 'high';
};

export const KIND_STYLE: Record<
  GraphNodeKind,
  { bg: string; badgeBg: string; minimap: string; icon: LucideIcon; label: string }
> = {
  source: {
    bg: 'bg-zinc-200',
    badgeBg: 'bg-white',
    minimap: '#e4e4e7',
    icon: Database,
    label: 'Source',
  },
  dataset: {
    bg: 'bg-amber-200',
    badgeBg: 'bg-white',
    minimap: '#fde68a',
    icon: Layers,
    label: 'Dataset',
  },
  transform: {
    bg: 'bg-emerald-200',
    badgeBg: 'bg-white',
    minimap: '#a7f3d0',
    icon: FileCode2,
    label: 'Transform',
  },
  hub: {
    bg: 'bg-purple-200',
    badgeBg: 'bg-white',
    minimap: '#e9d5ff',
    icon: Network,
    label: 'Hub',
  },
  sink: {
    bg: 'bg-sky-200',
    badgeBg: 'bg-white',
    minimap: '#bae6fd',
    icon: Target,
    label: 'Sink',
  },
  note: {
    bg: 'bg-yellow-100',
    badgeBg: 'bg-white',
    minimap: '#fef9c3',
    icon: StickyNote,
    label: 'Note',
  },
};

export const SUPERNODE_ICON = GitFork;

export const TRACE_STATUS_BADGE: Record<string, string> = {
  ok: 'bg-lime-300 text-black',
  exploded: 'bg-orange-300 text-black',
  filtered: 'bg-amber-300 text-black',
  merged: 'bg-sky-300 text-black',
  error: 'bg-red-300 text-black',
};
