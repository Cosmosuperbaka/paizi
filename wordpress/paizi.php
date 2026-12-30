<?php
/**
 * Plugin Name: 排字
 * Plugin URI: https://github.com/Cosmosuperbaka/paizi
 * Description: 为文章和页面的中西文正文排版，照顾词界、标点、英文断词和行间白缝。脚本随插件提供，不连接外部服务。
 * Version: @version@
 * Requires at least: 6.3
 * Requires PHP: 7.4
 * Author: Cosmosuperbaka
 * License: MIT
 * Update URI: https://github.com/Cosmosuperbaka/paizi
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

add_action(
	'wp_enqueue_scripts',
	static function () {
		if ( ! is_singular() || is_feed() ) {
			return;
		}
		wp_enqueue_script(
			'paizi',
			plugins_url( 'paizi.en-us.min.js', __FILE__ ),
			array(),
			'@version@',
			array(
				'strategy'  => 'defer',
				'in_footer' => true,
			)
		);
	}
);
