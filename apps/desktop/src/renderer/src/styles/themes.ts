import type { ThemeId } from '@agpet/core';

export interface ThemePalette {
  id: ThemeId;
  name: string;
  swatch: string;
  isDark: boolean;
  cardBg: string;
  cardBorder: string;
  subCardBg: string;
  pillBg: string;
  pillActiveBg: string;
  pillActiveText: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  divider: string;
  barColor: string;
  barHover: string;
  lineColor: string;
  progressTrack: string;
  progressFill: string;
  accent: string;
  panelPageBg: string;
}

export const THEMES: Record<ThemeId, ThemePalette> = {
  lavender: {
    id: 'lavender',
    name: '星云浅紫',
    swatch: '#E9E0F7',
    isDark: false,
    cardBg: 'rgba(250, 247, 253, 0.94)',
    cardBorder: 'rgba(189, 173, 214, 0.55)',
    subCardBg: 'rgba(241, 236, 248, 0.78)',
    pillBg: 'rgba(235, 227, 245, 0.75)',
    pillActiveBg: 'rgba(222, 210, 240, 0.95)',
    pillActiveText: '#4A367A',
    textPrimary: '#2D2342',
    textSecondary: '#5D5075',
    textMuted: '#8B7FA3',
    divider: 'rgba(189, 173, 214, 0.32)',
    barColor: '#B589A6',
    barHover: '#7C5AC2',
    lineColor: '#5B6C82',
    progressTrack: 'rgba(214, 203, 232, 0.6)',
    progressFill: '#A68868',
    accent: '#6B5BD6',
    panelPageBg: '#F4EFFA'
  },
  starlight: {
    id: 'starlight',
    name: '星夜暗紫',
    swatch: '#2B1F54',
    isDark: true,
    cardBg: 'rgba(24, 17, 50, 0.94)',
    cardBorder: 'rgba(167, 139, 250, 0.32)',
    subCardBg: 'rgba(43, 31, 84, 0.65)',
    pillBg: 'rgba(255, 255, 255, 0.08)',
    pillActiveBg: 'rgba(107, 91, 214, 0.45)',
    pillActiveText: '#F5EFFF',
    textPrimary: '#F5F1FF',
    textSecondary: '#C8BBE8',
    textMuted: '#8D7FB8',
    divider: 'rgba(167, 139, 250, 0.18)',
    barColor: '#9E8DF2',
    barHover: '#F5D27A',
    lineColor: '#9FE3F5',
    progressTrack: 'rgba(255, 255, 255, 0.12)',
    progressFill: '#F5D27A',
    accent: '#9FE3F5',
    panelPageBg: '#120D28'
  },
  sakura: {
    id: 'sakura',
    name: '樱花微粉',
    swatch: '#FADCEB',
    isDark: false,
    cardBg: 'rgba(255, 248, 251, 0.95)',
    cardBorder: 'rgba(236, 182, 210, 0.58)',
    subCardBg: 'rgba(251, 236, 244, 0.78)',
    pillBg: 'rgba(247, 224, 236, 0.72)',
    pillActiveBg: 'rgba(243, 202, 224, 0.95)',
    pillActiveText: '#7A2E58',
    textPrimary: '#3D2234',
    textSecondary: '#744D66',
    textMuted: '#A17C93',
    divider: 'rgba(236, 182, 210, 0.35)',
    barColor: '#D98CB3',
    barHover: '#B94E8A',
    lineColor: '#7A548A',
    progressTrack: 'rgba(240, 208, 225, 0.65)',
    progressFill: '#D46B9F',
    accent: '#C94B8B',
    panelPageBg: '#FDF2F7'
  },
  midnight: {
    id: 'midnight',
    name: '极夜炭黑',
    swatch: '#181A22',
    isDark: true,
    cardBg: 'rgba(20, 22, 30, 0.95)',
    cardBorder: 'rgba(148, 163, 184, 0.22)',
    subCardBg: 'rgba(32, 36, 48, 0.78)',
    pillBg: 'rgba(255, 255, 255, 0.07)',
    pillActiveBg: 'rgba(129, 140, 248, 0.28)',
    pillActiveText: '#E2E8F0',
    textPrimary: '#F1F5F9',
    textSecondary: '#CBD5E1',
    textMuted: '#64748B',
    divider: 'rgba(148, 163, 184, 0.16)',
    barColor: '#818CF8',
    barHover: '#38BDF8',
    lineColor: '#F5D27A',
    progressTrack: 'rgba(255, 255, 255, 0.1)',
    progressFill: '#38BDF8',
    accent: '#818CF8',
    panelPageBg: '#0E1017'
  }
};
