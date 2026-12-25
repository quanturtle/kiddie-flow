import React from 'react';
import { NodeData } from '../../store/types';

export interface NodeBodyProps {
  id: string;
  data: NodeData;
  localText: string;
  hasIncomingEdge: boolean;
  onTextChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onTextBlur: () => void;
  onImageUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onImageFile: (file: Blob) => void;
  onClearImage: () => void;
  onAddInput: () => void;
  onRemoveLastInput: () => void;
  onToggleInputs: () => void;
  onToggleOutput: () => void;
  onRunNode: () => void;
}

export interface NodeRenderer {
  minWidth: number;
  minHeight: number;
  columnMinWidth: { collapsed: number; expanded: number };
  Body: React.FC<NodeBodyProps>;
  CollapsedExtras?: React.FC<NodeBodyProps>;
  showsResizeHandle?: (data: NodeData, hasIncomingEdge: boolean) => boolean;
}
