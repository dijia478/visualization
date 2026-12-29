package com.dijia478.visualization.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.hamcrest.Matchers.comparesEqualTo;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
class LoanPlanningApiTest {
    private static final BigDecimal PRINCIPAL_IN_CNY = new BigDecimal("1000000");

    @Autowired
    private MockMvc mvc;
    @Autowired
    private ObjectMapper mapper;

    @Test
    void integerPrincipalComputesFirstInterestForBothMethods() throws Exception {
        ObjectNode loan = mapper.valueToTree(request().get("loan"));
        for (int type : new int[]{1, 2}) {
            loan.put("type", type);
            mvc.perform(post("/calculator/prepaymentCalculator").contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsBytes(loan)))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.loanAmount").value(comparesEqualTo(PRINCIPAL_IN_CNY), BigDecimal.class))
                .andExpect(jsonPath("$.data.monthLoanList[0].interest")
                    .value(comparesEqualTo(new BigDecimal("2916.66")), BigDecimal.class))
                .andExpect(jsonPath("$.data.monthLoanList[359].totalPrincipal")
                    .value(comparesEqualTo(PRINCIPAL_IN_CNY), BigDecimal.class));
        }
    }

    @Test
    void automaticRatePreviewKeepsPrepaymentCents() throws Exception {
        ObjectNode loan = mapper.valueToTree(request().get("loan"));
        loan.put("rateMode", "LPR");
        ObjectNode event = loan.putArray("prepaymentList").addObject();
        event.put("prepaymentDate", "2024-01-15");
        event.put("repayment", new BigDecimal("86.250001"));
        event.put("repaymentType", 2);
        event.put("newType", 1);
        mvc.perform(post("/calculator/ratePreview").contentType(MediaType.APPLICATION_JSON)
            .content(mapper.writeValueAsBytes(loan)))
            .andExpect(jsonPath("$.code").value(200))
            .andExpect(jsonPath("$.data.prepaymentRates[0].automatic").value(true))
            .andExpect(jsonPath("$.data.prepaymentRates[0].newRate")
                .value(comparesEqualTo(new BigDecimal("3.5")), BigDecimal.class))
            .andExpect(jsonPath("$.data.prepaymentRates[0].repayment")
                .value(comparesEqualTo(new BigDecimal("862500.01")), BigDecimal.class));
    }

    @Test
    void comparisonAndSolverKeepIntegerPrincipalAndFractionalPrepayment() throws Exception {
        ObjectNode request = mapper.valueToTree(request());
        request.put("repayment", new BigDecimal("10.000001"));
        mvc.perform(post("/calculator/planning/compare").contentType(MediaType.APPLICATION_JSON)
            .content(mapper.writeValueAsBytes(request)))
            .andExpect(jsonPath("$.code").value(200))
            .andExpect(jsonPath("$.data.scenarios[1].plan.loanAmount")
                .value(comparesEqualTo(PRINCIPAL_IN_CNY), BigDecimal.class))
            .andExpect(jsonPath("$.data.scenarios[1].plan.appliedPrepayments[0].repayment")
                .value(comparesEqualTo(new BigDecimal("100000.01")), BigDecimal.class));
        request.put("goal", "PAYMENT");
        request.put("targetPayment", 3000);
        mvc.perform(post("/calculator/planning/solve").contentType(MediaType.APPLICATION_JSON)
            .content(mapper.writeValueAsBytes(request)))
            .andExpect(jsonPath("$.code").value(200))
            .andExpect(jsonPath("$.data.scenario.key").value("reduce"))
            .andExpect(jsonPath("$.data.scenario.plan.loanAmount")
                .value(comparesEqualTo(PRINCIPAL_IN_CNY), BigDecimal.class));
    }

    @Test
    void allLoanEndpointsRejectFractionalOrOutOfRangePrincipalWithoutTruncating() throws Exception {
        ObjectNode request = mapper.valueToTree(request());
        request.put("goal", "PAYMENT");
        request.put("targetPayment", 3000);
        ObjectNode loan = request.with("loan");
        for (String amount : new String[]{"100.000001", "86.5", "0", "-1", "2147483648"}) {
            loan.put("amount", new BigDecimal(amount));
            for (String path : new String[]{"prepaymentCalculator", "ratePreview", "planning/compare", "planning/solve"}) {
                byte[] body = mapper.writeValueAsBytes(path.startsWith("planning/") ? request : loan);
                mvc.perform(post("/calculator/" + path).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(jsonPath("$.code").value(602));
            }
        }
    }

    @Test
    void comparisonAndSolverUseTheExistingWrappedApiContract() throws Exception {
        Map<String, Object> request = request();
        mvc.perform(post("/calculator/planning/compare").contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsBytes(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.scenarios[0].key").value("baseline"))
                .andExpect(jsonPath("$.data.scenarios[0].plan.loanAmount").value(1000000))
                .andExpect(jsonPath("$.data.scenarios[1].proposal.repayment").value(10))
                .andExpect(jsonPath("$.data.scenarios[1].proposal.newType").value(1))
                .andExpect(jsonPath("$.data.scenarios[1].nextPaymentDate").value("2025-02-15"));
        request.put("goal", "PAYMENT");
        request.put("targetPayment", 3500);
        mvc.perform(post("/calculator/planning/solve").contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsBytes(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.available").value(true))
                .andExpect(jsonPath("$.data.scenario.key").value("reduce"))
                .andExpect(jsonPath("$.data.scenario.proposal.repayment").isNumber());
    }

    @Test
    void nestedLoanAndMoneyPrecisionAreValidatedAtTheHttpBoundary() throws Exception {
        Map<String, Object> request = request();
        request.put("repayment", 0.0000001);
        mvc.perform(post("/calculator/planning/compare").contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsBytes(request)))
                .andExpect(jsonPath("$.code").value(602));
        request = request();
        Map<String, Object> invalidLoan = new LinkedHashMap<>();
        invalidLoan.put("amount", 0);
        request.put("loan", invalidLoan);
        mvc.perform(post("/calculator/planning/compare").contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsBytes(request)))
                .andExpect(jsonPath("$.code").value(602));
        request = request();
        request.put("prepaymentDate", "2025-01-19");
        mvc.perform(post("/calculator/planning/compare").contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsBytes(request)))
                .andExpect(jsonPath("$.code").value(801));
    }

    private Map<String, Object> request() {
        Map<String, Object> loan = new LinkedHashMap<>();
        loan.put("amount", 100);
        loan.put("year", 30);
        loan.put("rate", 3.5);
        loan.put("type", 1);
        loan.put("firstPaymentDate", "2024-01-15");
        loan.put("rateAdjustmentDay", 1);
        loan.put("rateMode", "FIXED");
        Map<String, Object> request = new LinkedHashMap<>();
        request.put("loan", loan);
        request.put("comparisonDate", "2025-01-20");
        request.put("prepaymentDate", "2025-02-10");
        request.put("repayment", 10);
        return request;
    }
}
