| Slice | Rule | Liquidated | Warned >= 5 min before | Hit rate (95% CI) | Warned, no liquidation within 60 min | Rate (95% CI) | Median lead (min) |
|---|---|---|---|---|---|---|---|
| volatile, all leverages | holdfast | 3230 | 2816 | 0.872 (0.860-0.883) | 2558 of 10183 | 0.251 (0.243-0.260) | 51 |
| volatile, all leverages | margin_call | 3230 | 244 | 0.076 (0.067-0.085) | 70 of 10253 | 0.007 (0.005-0.009) | 0 |
| volatile, all leverages | fixed_5pct | 3230 | 3145 | 0.974 (0.968-0.979) | 6609 of 10209 | 0.647 (0.638-0.657) | 278 |
| volatile, 10x | holdfast | 1153 | 981 | 0.851 (0.829-0.870) | 1137 of 5116 | 0.222 (0.211-0.234) | 65 |
| volatile, 10x | margin_call | 1153 | 74 | 0.064 (0.051-0.080) | 25 of 5129 | 0.005 (0.003-0.007) | 0 |
| volatile, 10x | fixed_5pct | 1153 | 1072 | 0.930 (0.914-0.943) | 1643 of 5079 | 0.323 (0.311-0.336) | 175 |
| volatile, 20x | holdfast | 2077 | 1835 | 0.883 (0.869-0.897) | 1421 of 5067 | 0.280 (0.268-0.293) | 47 |
| volatile, 20x | margin_call | 2077 | 170 | 0.082 (0.071-0.094) | 45 of 5124 | 0.009 (0.007-0.012) | 0 |
| volatile, 20x | fixed_5pct | 2077 | 2073 | 0.998 (0.995-0.999) | 4966 of 5130 | 0.968 (0.963-0.973) | 328 |
| volatile, without 2025-10-10 | holdfast | 2968 | 2610 | 0.879 (0.867-0.891) | 2397 of 9643 | 0.249 (0.240-0.257) | 53 |
| volatile, without 2025-10-10 | margin_call | 2968 | 241 | 0.081 (0.072-0.092) | 67 of 9713 | 0.007 (0.005-0.009) | 0 |
| volatile, without 2025-10-10 | fixed_5pct | 2968 | 2900 | 0.977 (0.971-0.982) | 6289 of 9670 | 0.650 (0.641-0.660) | 278 |
| calm days | holdfast | 49 | 49 | 1.000 (0.927-1.000) | 89 of 4315 | 0.021 (0.017-0.025) | 19 |
| calm days | margin_call | 49 | 22 | 0.449 (0.319-0.587) | 1 of 4316 | 0.000 (0.000-0.001) | 6 |
| calm days | fixed_5pct | 49 | 49 | 1.000 (0.927-1.000) | 2199 of 4307 | 0.511 (0.496-0.525) | 765 |

Success rule (EVAL_PLAN): MET
