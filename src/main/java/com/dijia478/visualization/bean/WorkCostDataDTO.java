package com.dijia478.visualization.bean;

import com.alibaba.fastjson2.annotation.JSONField;
import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Data;

import javax.validation.constraints.AssertTrue;
import javax.validation.constraints.DecimalMin;
import javax.validation.constraints.Digits;
import javax.validation.constraints.Max;
import java.math.BigDecimal;

/**
 * @author dijia478
 * @date 2023/09/26
 */
@Data
public class WorkCostDataDTO {

    /** 旧版可参与排名的最高分。 */
    public static final int MAX_SCORE = 200;

    /** 旧版以元为单位的日薪上限。 */
    public static final int MAX_DAILY_PAY = 20000;

    @Max(value = MAX_DAILY_PAY, message = "你是中彩票了吗？")
    private String num1;
    @Max(value = 24, message = "一天能有这么长？")
    private String num2;
    @Max(value = 24, message = "一天能有这么长？")
    private String num3;
    @Max(value = 24, message = "一天能有这么长？")
    private String num4;
    private String num5;
    private String num6;
    private String num7;
    private String num8;
    private String num9;
    private String num10;
    private String num11;

    @Digits(integer = 3, fraction = 2, message = "分数最多保留两位小数")
    @DecimalMin(value = "0", inclusive = false, message = "分数必须大于零")
    @Max(value = MAX_SCORE, message = "分数超过排名范围")
    private String result;

    /** 新版百分制，只提交总分，允许零分。 */
    @Digits(integer = 3, fraction = 2, message = "分数最多保留两位小数")
    @DecimalMin(value = "0", message = "分数不能为负")
    @Max(value = 100, message = "分数不能超过 100")
    private BigDecimal reportScore;

    @JsonIgnore
    private String ip;

    /** 同时支持旧页面和新版，禁止混用两种计分口径。 */
    @AssertTrue(message = "请提交一种性价比分数")
    @JsonIgnore
    @JSONField(serialize = false)
    public boolean isScoreValid() {
        return (result == null) != (reportScore == null);
    }
}
