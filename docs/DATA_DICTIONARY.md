# Open CPT CSV 数据字典

每次手动导出一个 UTF-8 BOM CSV。字段以逗号分隔，行分隔符为 CRLF，空字段代表缺失或该行类型不适用。实测数值保留 JS 原始精度。表格公式触发字符开头的用户文本会加前导单引号，数字类型保留符号。请使用 `session_uid` 做主键。

| 记录类型 | 关联字段与含义 |
|---|---|
| `metadata`, `config` | 使用 `metadata_key/metadata_value` 或 `config_key/config_value`。记录实际配置、版本、环境和时基。 |
| `trial` | `session_uid, trial_id` 唯一。含 `phase, block, practice_attempt, segment_id`。另有 `kind, pair_type,stim,modality,set,demand,is_go`。CPT 区块从 0 编号。 |
| `input_event` | 关联活动试次，可空。原事件时间 `event_time_perf_ms`、处理时间 `event_handled_perf_ms`、`event_type,event_key,pointer_type,key_repeat,event_class,event_rt_raw_ms`。重复和窗外事件保持独立。 |
| `session_event` | 暂停、中断、继续、全屏等。发生时间、关联试次及 `event_reason`。 |
| `extra` | CPT 兼容原窗外响应记录。窗口外响应同时有标准 `input_event`，按事件分析时使用后者。 |
| `raf_frame` | 有 `frame_delta_raw_ms`、时间及试次关联。暂停后的不连续帧间隔为空。 |
| `long_task` | 在浏览器支持时记录长任务起止时间。与试次重叠可在 `timing_flags` 查找。 |
| `quality` | 计数和值放在应用的原键/值字段。含各正式状态计数、预期总数、完整性问题和输入类别计数。 |
| `metric` | 见下表。总体、区块、半程、时间窗口、条件和敏感性分析均用同一结构。 |

## 公共字段

- `schema_version` 为长表结构版本。 `protocol_id, protocol_version, protocol_fingerprint` 标识协议和参数组合。指纹为排序后配置和协议 ID 的 FNV-1a 64 位散列，排除被试、会话标签和随机种子。比较时保留软件版本、输入设备和全部配置。
- `participant_id, session_uid, session_started_utc, test_mode, seed` 标识参与编号、会话、开始时间、练习/跳过练习路径及有效种子。设备与 OS 为浏览器提示，物理刷新率和浏览器缩放为空或 unknown。
- `trial_state` 为 planned、presented、completed、technical_invalid、interrupted、not_presented 之一。报告前应只余终态。 `technical_valid=1` 表示 completed 且属于可用采集记录。 `exclusion_reason` 留存适用理由。CPT cue 即使有效也不参与 probe 分母。
- `planned_onset_perf_ms, software_onset_perf_ms, planned_offset_perf_ms, software_offset_perf_ms, response_close_perf_ms` 是软件单调时基上的计划/记录值。原 `onset_ms` 在听觉有映射时是估计输出；新增 `software_onset_perf_ms` 始终为软件调度。
- `planned_isi_after_ms` 为当前刺激之后的配置间隔，`planned_isi_before_ms, software_isi_before_ms, software_soa_before_ms` 为从上一刺激得到的前置量。`response_rt_raw_ms` 与旧 RT 列取同一原始计算值。

- `audio_buffer_ms, audio_output_estimate_ms, audio_mapping, audio_error` 记录音频缓冲区、输出估计、映射来源与错误。 `timing_flags` 可含 long_task_overlap、long_frame、raf_cadence_shift、unmapped_audio。

## 指标字段

| 字段 | 定义 |
|---|---|
| `metric_id, analysis_set_id` | 稳定英文指标和分析集合，定义见 METHODS |
| `condition_type, condition_value` | 分层名称和值。总体层为 overall。多个文件用会话、协议指纹、指标和分层联合识别 |
| `estimate, unit` | 未四舍五入估计值和单位（ms、ms/min、ms/s、proportion、proportion/min、ratio、count） |
| `n, denominator` | 有效样本数或实际匹配对数；比例的分母明确。SSRT 的 N 为 Go 积分样本量，denominator 为 Stop 数 |
| `window_start_s, window_end_s` | 2026.12.3 起，固定/滑动窗为有效施测秒数的名义起止；半程/区块为实际纳入记录的首末有效秒数。旧版为观测首末的相对软件时间。 |
| `ci_low, ci_high, ci_method` | Wilson 95% 描述区间或空值；行为依赖性见 METHODS |
| `status, reason, algorithm_version` | `valid/caution/invalid/not_applicable`、稳定原因标识、统计版本 |

最小跨会话提取示例。输出保留被试、会话、协议和所有指标维度。

```bash
python3 tests/reference.py --extract samples/*.csv > metrics.csv
```

### 计分版本 2026.12.2

- CPT `isi_common_response_window_ms` 是前置 ISI 条件比较共同使用的反应窗截止，单位为 ms。对应条件指标与总体指标使用不同窗口口径。
- `constant_response_pattern` 标记仅供审计的计算值，读取研究估计时结合 `status` 过滤。
- CPT `superseded_by_earlier_response` 标记同一试次中先送达但实际发生时间较晚的输入。


### 计分版本 2026.12.3

- CSV 仍是 schema `2.0`，列名和顺序、记录类型、协议标识、指纹算法保持兼容。用 `algorithm_version` 区分计分语义。历史 CSV 的原始时间和统计值保持原义。历史缺少活动段时无法可靠恢复有效时间，应保留为缺失。
- `session_event` 中 `event_type=active_clock_segment` 用 `phase`、`event_time_perf_ms`、`event_end_perf_ms` 保存活动段。正式阶段从首段累计，自段起点加该试次 `software_onset_perf_ms` 的段内偏移。两个时间字段仍使用浏览器单调时钟；起点与终点之间的间隔为活动时长。多次练习仍按各自的 `practice_attempt` 读取原始试次，正式趋势只用 test。
- CPT `audio_response_unscored` 保留无可靠映射的输入时间，听觉 `onset_ms` 和 RT 为空。排除可见 `audio_onset_unmapped`、`following_audio_onset_unmapped`、`audio_slot_overlap`、`preceding_audio_overlap`、`preceding_audio_overlap_unresolved`。`audio_slot_risk` 是计划风险事件；`audio_overlap` 是映射重叠事件。其含义见方法文档。
- CPT `early_response_sensitivity/at_least_100_ms` 是原分母的单独重计层，`early_rt_n` 保留被忽略的首反应数，`early_recovered_response_n` 为有后续有效反应的试次数。`modality_by_demand` 和 `modality_by_demand_block` 增加计划目标/非目标计数。区块条件值采用一基编号，原始 CPT `block` 列仍为零基。
- `quality` 行的 `technical_quality` 为 `completed/review/invalid`；`metadata` 行的 `clinical_validation` 为 `unvalidated`。指标性质由指标 ID/分析层确定，估计可用性读 `status` 和 `reason`。`invalid` 或 `not_applicable` 状态下 CSV 可保留计算痕迹供审计。

## 计分版本 2026.12.6

CSV 表头、原列序和 schema `2.0` 保留。输入事件的旧键/值列在本版用来记录 `raw_input_timestamp_ms`，其余原始输入仍可正常读取。有效纪元时间减同一页 timeOrigin，按理由标记；无值或零值回退到处理时刻。未来或不属于本时基的输入保留原始值，归类为 `invalid_timestamp`，标准化时间为空。非主指针或非主键记录为 `ignored_pointer`，均不进入计分。

`slow_rt_*` 用会话正确 RT 的 Type 7 P90 作为描述阈值，只计严格大于 P90 的值。试次位置滞后用 `condition_type=trial_lag`，每个 lag 的 N 为实际配对数。错误序列记录有总数、最长长度、每种长度的频数和开始位置。起点键为类别、区块和原计划一基位置。窗口记录中 `window_coverage_s` 是窗内首末合格软件呈现的时差，名义窗边界仍独立保留。

视听分层新增 `eligible_target_base_rate` 与 `planned_probe_exclusion_rate`，分母分别为有效 probe 和全部计划 probe。排除率包括未呈现。
