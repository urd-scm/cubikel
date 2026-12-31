<!-- The logo of Cubikel, made by `kubi/logo.py`: change it there. The head alone on narrow screens. -->
<svg class="full" viewBox="0 0 988 200" role="img" aria-label="Cubikel">
	<path
		fill="currentColor"
		d="M0 84.4 27.7 57.2H87V84.2H40.9L29.6 95.2V156L40.9 167H87V194H27.7L0 166.8ZM130 194 102.2 166.8V83.2H131.9V156L143.1 167H161.5V83.2H191.1V194ZM206.3 57.2H236V83.2H267.5L295.3 110.2V166.8L267.5 194H206.3ZM254.4 110.2H236V167H254.4L265.6 156V121ZM310.5 56.6 330.8 36.9 350.9 56.6 330.8 76.4ZM316 194V83.2H345.6V194ZM457.7 194H422L399.8 153.2H395.8V194H366.1V57.2H395.8V129.4H397.1L422 83.2H457.5L427.7 139.1ZM561.8 125 534.1 152.2H502.6V156L513.8 167H561.8V194H500.6L472.9 166.8V110.2L500.6 83.2H534.1L561.8 110.2ZM513.8 110.2 502.6 121V125H521L528.6 117.6L521 110.2ZM604.8 194 577 166.8V57.2H606.7V156L617.9 167H622.2V194Z"
	/>
	<g transform="translate(658)">
		<path
			d="M76 140L110 140L110 184L102 192L84 192L76 184Z"
			fill="#b58cb4"
			class="walls"
			stroke-width="12"
			stroke-linejoin="miter"
		/><path
			d="M232 140L266 140L266 184L258 192L240 192L232 184Z"
			fill="#b58cb4"
			class="walls"
			stroke-width="12"
			stroke-linejoin="miter"
		/><path
			d="M8 91L64 35L258 35L288 65L288 148L272 164L34 164L8 138Z"
			fill="#b58cb4"
			class="walls"
			stroke-width="12"
			stroke-linejoin="miter"
		/><path d="M36 146L74 146L74 184L66 192L44 192L36 184Z" fill="#b58cb4" /><path
			d="M36 160V184L44 192H66L74 184V160"
			fill="none"
			class="walls"
			stroke-width="12"
		/><path d="M190 146L228 146L228 184L220 192L198 192L190 184Z" fill="#b58cb4" /><path
			d="M190 160V184L198 192H220L228 184V160"
			fill="none"
			class="walls"
			stroke-width="12"
		/><g transform="translate(152 8) scale(1)">
			<path
				d="M10 16L20 6L30 6L38 14L38 40L10 40Z"
				fill="#f59ac0"
				class="walls"
				stroke-width="12"
				stroke-linejoin="miter"
			/><path
				d="M134 14L142 6L152 6L162 16L162 40L134 40Z"
				fill="#f59ac0"
				class="walls"
				stroke-width="12"
				stroke-linejoin="miter"
			/><path d="M6 46L28 24L144 24L166 46L166 90L134 122L38 122L6 90Z" fill="#b58cb4" /><path
				d="M38 90L62 66L110 66L134 90L134 108L120 122L52 122L38 108Z"
				fill="#fdf3ea"
			/><path
				d="M6 46L28 24L144 24L166 46L166 90L134 122L38 122L6 90Z"
				fill="none"
				class="walls"
				stroke-width="12"
				stroke-linejoin="miter"
			/><circle cx="34" cy="59" r="7.5" fill="#2c1033" /><circle
				cx="138"
				cy="59"
				r="7.5"
				fill="#2c1033"
			/><path d="M86 92V109" stroke="#2c1033" stroke-width="7" /><path
				d="M86 48L124 73L86 98L48 73Z"
				fill="#8440bd"
			/>
		</g>
	</g>
</svg>
<svg class="head" viewBox="0 0 172 128" role="img" aria-label="Cubikel">
	<path
		d="M10 16L20 6L30 6L38 14L38 40L10 40Z"
		fill="#f59ac0"
		class="walls"
		stroke-width="12"
		stroke-linejoin="miter"
	/><path
		d="M134 14L142 6L152 6L162 16L162 40L134 40Z"
		fill="#f59ac0"
		class="walls"
		stroke-width="12"
		stroke-linejoin="miter"
	/><path d="M6 46L28 24L144 24L166 46L166 90L134 122L38 122L6 90Z" fill="#b58cb4" /><path
		d="M38 90L62 66L110 66L134 90L134 108L120 122L52 122L38 108Z"
		fill="#fdf3ea"
	/><path
		d="M6 46L28 24L144 24L166 46L166 90L134 122L38 122L6 90Z"
		fill="none"
		class="walls"
		stroke-width="12"
		stroke-linejoin="miter"
	/><circle cx="34" cy="59" r="7.5" fill="#2c1033" /><circle
		cx="138"
		cy="59"
		r="7.5"
		fill="#2c1033"
	/><path d="M86 92V109" stroke="#2c1033" stroke-width="7" /><path
		d="M86 48L124 73L86 98L48 73Z"
		fill="#8440bd"
	/>
</svg>

<style>
	svg {
		display: block;
		height: var(--logo, 2.25rem);
		width: auto;
	}
	.walls {
		stroke: light-dark(#2c1033, #7d5c88);
	}
	.head {
		display: none;
	}
	@media (max-width: 40rem) {
		.full {
			display: none;
		}
		.head {
			display: block;
		}
	}
</style>
