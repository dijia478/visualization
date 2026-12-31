package com.dijia478.visualization.bean;

import lombok.Value;

/**
 * 工作性价比提交时的榜单结果，同分并列。
 *
 * @author dijia478
 * @date 2026/12/30
 */
@Value
public class WorkCostRankingVO {

    /** 名次，从 1 开始。 */
    Integer rank;

    /** 有效成绩总数，包含本次成绩。 */
    Integer total;

    /** 严格低于本次成绩的占比。 */
    String percent;
}
