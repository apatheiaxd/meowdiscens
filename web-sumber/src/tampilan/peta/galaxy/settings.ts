// Dipotong dari settings.ts Galaxy View: hanya bentuk pilihan dan toLayoutParams. Sisanya menyimpan setelan Obsidian.
export interface BloomSettings {
	strength: number;
	radius: number;
	threshold: number;
}

export interface PhysicsSettings {
	repel: number; // 正值，布局内取负作 charge
	linkDistance: number;
	linkStrength: number; // 倍率：1 = d3 默认（1/min(端点度数)）
	centerPull: number;
	flatten: number; // 0=球体，>0=Y 轴压扁 → 银河盘
	coreGravity: number; // 径向核心引力：致密亮核（度数加权）；可为负=向外爆发（超新星）
	spiral: number; // 切向旋臂力：0=无臂
}

export type SizeBy = 'degree' | 'fileSize' | 'uniform';

export interface LookSettings {
	nodeSize: number; // 倍率
	linkOpacity: number;
	linkCurve: number; // 连线弯曲 0–1（0=直线，几何退化为单段，与旧行为等价）
	twinkle: number; // 亮星眨眼频率（0=关）
	sizeBy: SizeBy; // 节点「质量」依据
}

/** 深空背景形态层（v0.4）：三层各自独立开关（0=关），预设给组合，用户可逐层自定义 */
export interface SpaceSettings {
	nebula: number; // 星云天幕强度 0–1（一次性烘焙纹理，强度只调透明度）
	fieldStars: number; // 空间浮星密度 0–1（体积内散布，近大远小视差）
	clusterClouds: number; // 集群云雾强度 0–1（稠密星团上的彩色云团）
}

export function toLayoutParams(p: PhysicsSettings): import('./types').LayoutParams {
	return {
		charge: -p.repel,
		linkDistance: p.linkDistance,
		linkStrength: p.linkStrength,
		centerPull: p.centerPull,
		flatten: p.flatten,
		coreGravity: p.coreGravity,
		spiral: p.spiral,
		velocityDecay: 0.6,
	};
}
