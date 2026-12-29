package com.dijia478.visualization.bean;

import com.fasterxml.jackson.annotation.JsonSetter;
import lombok.Data;

import javax.validation.Valid;
import javax.validation.constraints.Digits;
import javax.validation.constraints.Max;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotNull;
import java.math.BigDecimal;
import java.util.List;

/**
 * 前端请求的参数
 *
 * @author dijia478
 * @date 2023/8/9
 */
@Data
public class LoanDTO {

    /** 贷款本金按整万元填写，保留原始精度供校验，避免小数被截断。 */
    @NotNull(message = "贷款金额不能为空")
    @Min(value = 1, message = "贷款金额不能小于1万元")
    @Max(value = Integer.MAX_VALUE, message = "贷款金额过大，请按万元填写")
    @Digits(integer = 10, fraction = 0, message = "贷款金额请按万元填写正整数")
    private BigDecimal amount;

    @NotNull(message = "贷款期限不能为空")
    @Max(value = 30, message = "贷款期限不能大于30年")
    @Min(value = 1, message = "贷款期限不能小于1年")
    private Integer year;

    @NotNull(message = "贷款利率不能为空")
    @Min(value = 0, message = "贷款利率不能小于0")
    private Double rate;

    @NotNull(message = "还款方式不能为空")
    @Min(value = 1, message = "还款方式必须为1或2")
    @Max(value = 2, message = "还款方式必须为1或2")
    private Integer type;

    private Integer prepayment;

    private Integer firstHouse;

    @Valid
    private List<PrepaymentDTO> prepaymentList;

    /** JSON 金额直接读为十进制数，避免按整数万元截断。 */
    @JsonSetter("amount")
    public void setAmount(BigDecimal amount) {
        this.amount = amount;
    }

    /** 保留原有 Java 调用方按整数万元传入金额的方式。 */
    public void setAmount(Integer amount) {
        this.amount = amount == null ? null : BigDecimal.valueOf(amount);
    }

}
