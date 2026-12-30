import type { Trait } from './preference.ts';

/** 英文盲选另取短文，与上方带标记的对照不重复。 */
export const english = [
	'After the last train pulled away, a porter crossed the tracks with a small blue watering can. The roses on the far platform were his.',
	'We had all afternoon to find the path to the sea. By the time we saw the first strip of blue between the trees, the tide was coming in.',
	'The light above the kitchen table swung a little whenever a bus went by. For years I thought every lamp in the city did the same.',
	'A book came back to the library with a folded map inside. In one corner a child had drawn a red line from the station to our door.',
	'At the end of the lane a boy was teaching his little sister to ride. Each time she looked back he was a few steps farther away.',
	'You could tell when the baker had opened his door by the way the pigeons left the roof of the post office and crossed the square.',
	'On the way home we stopped to listen to a piano on the second floor. The same four bars came down to us again and again, a little faster each time.',
	'All winter the old boat lay upside down in the grass. One bright morning in April we found a pair of muddy boots and two new oars beside it.',
	'Every Sunday my father took his chair out into the yard. He liked to read the paper in a spot where the sun would reach him by nine.',
	'Before the rain began I could see the far side of the lake. Then the houses faded one by one until only the light at the end of the pier was left.',
	'At noon the shadow of the clock tower fell across the steps of the museum. A row of school bags stood in the shade, each with a name in white ink.',
	'For a while the snow was too fine to see against the sky. It showed up first as a thin white line along the top of the garden gate.',
];

/** 盲选用的短文：四五行，一眼看得完，长短差不多。 */
export const passages: Readonly<Record<Trait['sample'], readonly string[]>> = {
	prose: [
		'早市还没散，卖藕的老人已经开始收摊。他把剩下的两节包进荷叶，说什么也不肯要钱，只说天要下雨了，早点回去。走到桥头，雨果然落了下来，打在荷叶上，声音比雨本身还要大。',
		'书店二楼靠窗的位置很难等到。来的人大多坐一整个下午，面前摊着一本看了几页的书，其实在看楼下的街。老板从不催，只在天黑以前上来把灯打开，顺手给窗台上的薄荷浇一点水。',
		'搬家那天翻出一盒旧磁带，标签上的字是铅笔写的，已经淡得认不出来。我们借来一台录音机，按下去，先是一阵沙沙的杂音，然后有人咳嗽了一声，说：“开始了吗？”',
		'山里的信号时有时无，消息常常隔一夜才到。后来大家索性不再等，把要说的话写在纸条上，压在驿站的茶壶底下。谁下山谁就带走，谁上山谁就带回来。',
		'她修钟表修了四十年，眼睛不如从前了，手却还是稳的。客人问她怎么判断一只表还能不能走，她说不用看，先听；走得准的表，声音里没有犹豫。',
		'冬天的图书馆关门很早，管理员会提前十分钟摇一次铃。铃声不大，刚好够让人从书里抬起头来，发现窗外已经全黑了，玻璃上只剩下自己和一排排的灯。',
		'这条路以前是铁轨，枕木拆走以后种了两排银杏。秋天落叶的时候，扫地的人故意留下一段不扫，说是给孩子们踩的。其实大人也爱从那里走，只是走得慢些，装作在看手机。',
		'老师让我们各写一句关于雨的话。有人写雨是斜的，有人写雨有铁锈的味道；最后一个同学站起来，念道：“雨停的时候，整条街都在滴水。”教室里安静了好一会儿。',
		'食堂的阿姨记得每个人的口味：不要香菜的，多加辣的，米饭只要半碗的。毕业那天她站在窗口后面，把勺子举得高高的，说以后回来，照旧。',
	],
	mixed: [
		'新的相机用 USB-C 充电，充满大约要 80 分钟。照片先存进 SD 卡，回家再导进 Lightroom 里调色，一个下午能处理 200 多张，导出的 JPEG 每张不到 5MB。',
		'他把旧笔记本重装成 Linux，开机从 40 秒缩到 9 秒，风扇也安静了。平时写点 Markdown，晚上用 ffmpeg 压几集老动画，CPU 温度一直没有超过 65℃。',
		'去年秋天我们在 GitHub 上开了一个小项目，README 只有三行，issue 却来了 40 多个。第一个 pull request 是一位读者改的错别字，我们高兴了一整天。',
		'地铁 2 号线的末班车是 23:15，再晚就只能等 N7 路夜班车。车上人不多，有人戴着耳机听 podcast，有人抱着一盆刚买的 monstera 打瞌睡。',
	],
};
